require('dotenv').config();
const pool = require('./db');

// Usage: npm run db:seed -- 2026 12
// Defaults to the current month when year/month are omitted.
const now = new Date();
const year = Number(process.argv[2] || now.getFullYear());
const month = Number(process.argv[3] || now.getMonth() + 1);
if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
  console.error('Usage: npm run db:seed -- YYYY MM'); process.exit(1);
}
const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;

(async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const normalShift = await client.query(
      `INSERT INTO shifts(name,start_time,end_time,grace_period_minutes,status)
       VALUES ('GENERAL_DAY','09:00','18:00',15,TRUE)
       ON CONFLICT(name) DO UPDATE SET start_time=EXCLUDED.start_time,
       end_time=EXCLUDED.end_time, grace_period_minutes=EXCLUDED.grace_period_minutes,
       status=TRUE RETURNING id`
    );
    const rosterShift = await client.query(
      `INSERT INTO shifts(name,start_time,end_time,grace_period_minutes,status)
       VALUES ('ROSTER_DAY','10:00','19:00',10,TRUE)
       ON CONFLICT(name) DO UPDATE SET start_time=EXCLUDED.start_time,
       end_time=EXCLUDED.end_time, grace_period_minutes=EXCLUDED.grace_period_minutes,
       status=TRUE RETURNING id`
    );
    const normalShiftId = normalShift.rows[0].id;
    const rosterShiftId = rosterShift.rows[0].id;

    const employees = [
      ['EMP_NORMAL', 'Normal', 'Shift', true, normalShiftId],
      ['EMP_ROSTER', 'Roster', 'Fallback', true, null],
      ['EMP_NO_ROSTER', 'No', 'Roster', true, null],
      ['EMP_INACTIVE', 'Inactive', 'Employee', false, normalShiftId],
    ];
    const employeeIds = {};
    for (const [code, first, last, active, shiftId] of employees) {
      const result = await client.query(
        `INSERT INTO employees(employee_code,first_name,last_name,status,shift_id)
         VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(employee_code) DO UPDATE SET first_name=EXCLUDED.first_name,
         last_name=EXCLUDED.last_name,status=EXCLUDED.status,shift_id=EXCLUDED.shift_id
         RETURNING id`, [code, first, last, active, shiftId]
      );
      employeeIds[code] = result.rows[0].id;
    }

    await client.query(
      `INSERT INTO cameras(name,camera_code,location,status)
       VALUES ('Main Gate CCTV','CAM001','Main Gate',TRUE)
       ON CONFLICT(camera_code) DO UPDATE SET status=TRUE, name=EXCLUDED.name`
    );
    await client.query(
      `INSERT INTO cameras(name,camera_code,location,status)
       VALUES ('Disabled CCTV','CAM002','Old Gate',FALSE)
       ON CONFLICT(camera_code) DO UPDATE SET status=FALSE, name=EXCLUDED.name`
    );
    const camera = await client.query('SELECT id FROM cameras WHERE camera_code=$1', ['CAM001']);

    // Build roster entries for every calendar day of the selected month.
    const first = new Date(Date.UTC(year, month - 1, 1));
    const next = new Date(Date.UTC(year, month, 1));
    for (let d = new Date(first); d < next; d.setUTCDate(d.getUTCDate() + 1)) {
      const date = d.toISOString().slice(0, 10);
      await client.query(
        `INSERT INTO employee_rosters
         (employee_id,roster_date,shift_id,shift_start_time,shift_end_time,grace_period_minutes,is_active)
         VALUES($1,$2,$3,'10:00','19:00',10,TRUE)
         ON CONFLICT(employee_id,roster_date) DO UPDATE SET shift_id=EXCLUDED.shift_id,
         shift_start_time=EXCLUDED.shift_start_time,shift_end_time=EXCLUDED.shift_end_time,
         grace_period_minutes=EXCLUDED.grace_period_minutes,is_active=TRUE`,
        [employeeIds.EMP_ROSTER, date, rosterShiftId]
      );
    }

    await client.query('COMMIT');
    console.log(`Seed complete for ${monthStart.slice(0,7)}.`);
    console.log('Normal employee: EMP_NORMAL (09:00, 15-minute grace)');
    console.log('Roster employee: EMP_ROSTER (10:00, 10-minute grace; roster inserted for every day in month)');
    console.log('No roster employee: EMP_NO_ROSTER');
    console.log('Inactive employee: EMP_INACTIVE');
    console.log(`Active camera: CAM001 (database id ${camera.rows[0].id}); inactive camera: CAM002`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Seed error:', error.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
})();
