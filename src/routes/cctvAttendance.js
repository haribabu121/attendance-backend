const express = require('express');
const pool = require('../db');
const router = express.Router();

const TIME_ZONE = 'Asia/Kolkata';

function getLocalDate(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function toLocalShiftDateTime(date, time, addDay = false) {
  const [year, month, day] = date.split('-').map(Number);
  const localDate = new Date(Date.UTC(year, month - 1, day + (addDay ? 1 : 0)));
  const datePart = `${localDate.getUTCFullYear()}-${String(localDate.getUTCMonth() + 1).padStart(2, '0')}-${String(localDate.getUTCDate()).padStart(2, '0')}`;
  // The database comparison is timezone-aware; India has a fixed UTC+05:30 offset.
  return new Date(`${datePart}T${String(time).slice(0, 8)}+05:30`);
}

function isOvernight(startTime, endTime) {
  return String(endTime).slice(0, 8) <= String(startTime).slice(0, 8);
}

router.post('/in-timeCCTV', async (req, res) => {
  const { employee_id, camera_id } = req.body;
  const detectionValue = req.body.detection_time || req.body.time;

  if (!employee_id || !camera_id || !detectionValue) {
    return res.status(400).json({
      success: false,
      message: 'employee_id, camera_id and detection_time are required.',
    });
  }

  const detectionTime = new Date(detectionValue);
  if (Number.isNaN(detectionTime.getTime())) {
    return res.status(400).json({ success: false, message: 'Invalid detection_time. Send a valid ISO-8601 timestamp.' });
  }

  const attendanceDate = getLocalDate(detectionTime);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const employeeResult = await client.query(
      `SELECT e.id, e.employee_code, e.first_name, e.last_name, e.status,
              e.shift_id, s.name AS shift_name, s.start_time, s.end_time,
              s.grace_period_minutes
       FROM employees e
       LEFT JOIN shifts s ON s.id=e.shift_id AND s.status=TRUE
       WHERE e.id=$1`, [employee_id]
    );
    if (!employeeResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }
    const employee = employeeResult.rows[0];
    if (!employee.status) {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: 'Employee is inactive.' });
    }

    const cameraResult = await client.query(
      'SELECT id, camera_code, status FROM cameras WHERE id=$1', [camera_id]
    );
    if (!cameraResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Camera not found.' });
    }
    if (!cameraResult.rows[0].status) {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: 'Camera is inactive.' });
    }

    let shift = null;
    let shiftSource = null;

    // Priority 1: employee's active normal shift. Do not require a same-day roster.
    if (employee.shift_id && employee.start_time && employee.end_time) {
      shift = {
        shift_name: employee.shift_name,
        start_time: employee.start_time,
        end_time: employee.end_time,
        grace_period_minutes: employee.grace_period_minutes,
      };
      shiftSource = 'NORMAL_SHIFT';
    } else {
      // Priority 2: when normal shift is missing/inactive, use this date's active roster.
      const rosterResult = await client.query(
        `SELECT r.shift_start_time AS start_time, r.shift_end_time AS end_time,
                r.grace_period_minutes, COALESCE(s.name, 'ROSTER_SHIFT') AS shift_name
         FROM employee_rosters r
         LEFT JOIN shifts s ON s.id=r.shift_id AND s.status=TRUE
         WHERE r.employee_id=$1 AND r.roster_date=$2 AND r.is_active=TRUE
         LIMIT 1`, [employee.id, attendanceDate]
      );
      if (rosterResult.rowCount) {
        shift = rosterResult.rows[0];
        shiftSource = 'ROSTER';
      }
    }

    if (!shift) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        success: false,
        message: 'No active shift or roster found for employee today.',
        attendance_date: attendanceDate,
      });
    }

    const shiftStart = toLocalShiftDateTime(attendanceDate, shift.start_time);
    const overnight = isOvernight(shift.start_time, shift.end_time);
    const shiftEnd = toLocalShiftDateTime(attendanceDate, shift.end_time, overnight);
    const graceEnd = new Date(shiftStart.getTime() + Number(shift.grace_period_minutes) * 60 * 1000);

    if (detectionTime < shiftStart) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'BEFORE_SHIFT_START',
        message: 'CCTV detection is before the shift start time.',
        shift_source: shiftSource,
        shift_start: shiftStart.toISOString(),
        detection_time: detectionTime.toISOString(),
      });
    }
    if (detectionTime > graceEnd) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'CCTV_WINDOW_EXPIRED',
        message: 'CCTV attendance window expired. Detection is after the allowed grace period.',
        shift_source: shiftSource,
        shift_start: shiftStart.toISOString(),
        grace_end: graceEnd.toISOString(),
        detection_time: detectionTime.toISOString(),
      });
    }

    const existing = await client.query(
      'SELECT id FROM attendance WHERE emp_id=$1 AND attendance_date=$2',
      [employee.id, attendanceDate]
    );
    if (existing.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Attendance already exists for this employee today.' });
    }

    const inserted = await client.query(
      `INSERT INTO attendance(emp_id,attendance_date,in_time,camera_id,source,shift_source)
       VALUES($1,$2,$3,$4,'CCTV',$5)
       RETURNING id,emp_id,attendance_date,in_time,camera_id,shift_source`,
      [employee.id, attendanceDate, detectionTime.toISOString(), camera_id, shiftSource]
    );
    await client.query('COMMIT');

    return res.status(201).json({
      success: true,
      message: 'CCTV attendance recorded successfully.',
      attendance: inserted.rows[0],
      timing: {
        detection_time: detectionTime.toISOString(),
        scheduled_shift_start: shiftStart.toISOString(),
        scheduled_shift_end: shiftEnd.toISOString(),
        grace_end: graceEnd.toISOString(),
        shift_source: shiftSource,
        shift_name: shift.shift_name,
      },
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'Attendance already exists for this employee today.' });
    }
    console.error('in-timeCCTV error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error.' });
  } finally {
    client.release();
  }
});

module.exports = router;
