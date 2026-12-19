# CCTV Attendance API (Node.js + PostgreSQL)

Standalone API for testing `POST /in-timeCCTV` with normal-shift priority and monthly-roster fallback.

## 1. Requirements
- Node.js 18+
- PostgreSQL 13+
- Postman (optional; Jest/Supertest tests are included)

## 2. Create database
Open pgAdmin Query Tool or `psql` and run:

```sql
CREATE DATABASE cctv_attendance_test;
```

## 3. Configure environment
Copy `.env.example` to `.env` and set your PostgreSQL password and database details.

PowerShell:

```powershell
Copy-Item .env.example .env
```

Edit `.env`:

```env
PORT=5000
DB_HOST=localhost
DB_PORT=5432
DB_NAME=cctv_attendance_test
DB_USER=postgres
DB_PASSWORD=YOUR_POSTGRES_PASSWORD
DB_SSL=false
```

## 4. Install packages and create tables
Run these commands from this project folder:

```powershell
npm install
npm run db:schema
```

## 5. Insert normal shift and one-month roster test data
For the current month:

```powershell
npm run db:seed
```

For a specific month (example December 2026):

```powershell
npm run db:seed -- 2026 12
```

Seeded test records:

| Employee code | Normal shift | Roster | Expected path |
|---|---|---|---|
| EMP_NORMAL | GENERAL_DAY 09:00–18:00, 15 min grace | Not required | Normal shift |
| EMP_ROSTER | NULL | Every day of selected month, 10:00–19:00, 10 min grace | Roster fallback |
| EMP_NO_ROSTER | NULL | None | Reject |
| EMP_INACTIVE | GENERAL_DAY | Not relevant | Reject inactive employee |

Cameras: `CAM001` active and `CAM002` inactive.

## 6. Start backend

```powershell
npm start
```

Check `http://localhost:5000/health`. Expected response:

```json
{"success":true,"message":"CCTV attendance API is running."}
```

## 7. Postman API test

Method: `POST`

URL: `http://localhost:5000/in-timeCCTV`

Header: `Content-Type: application/json`

Example normal-shift request (replace employee/camera IDs with IDs from your database):

```json
{
  "employee_id": 1,
  "camera_id": 1,
  "detection_time": "2026-12-19T09:05:00+05:30"
}
```

Roster fallback request: use the `EMP_ROSTER` employee ID and a date covered by the seeded month, for example `2026-12-19T10:05:00+05:30`.

The API also accepts the old field name `time` in place of `detection_time`.

## 8. Run test cases
Make sure PostgreSQL is running, schema and seed are loaded, and then run:

```powershell
npm test
```

The tests cover normal shift success, before shift start, grace expiry, roster fallback, missing roster, duplicate attendance, inactive employee, inactive camera, and missing request fields.

## 9. Useful PostgreSQL verification queries

```sql
SELECT e.employee_code, e.shift_id, s.name AS normal_shift
FROM employees e
LEFT JOIN shifts s ON s.id = e.shift_id
ORDER BY e.id;

SELECT e.employee_code, r.roster_date, r.shift_start_time,
       r.shift_end_time, r.grace_period_minutes, r.is_active
FROM employee_rosters r
JOIN employees e ON e.id = r.employee_id
ORDER BY e.employee_code, r.roster_date;

SELECT a.id, e.employee_code, a.attendance_date, a.in_time,
       a.shift_source, a.camera_id
FROM attendance a
JOIN employees e ON e.id = a.emp_id
ORDER BY a.id DESC;
```

## Notes
- All dates used for roster lookup are derived in `Asia/Kolkata`.
- Normal shift is preferred when the employee has an active normal shift. The same-day roster is not consulted in that case.
- If normal shift is NULL or inactive, the API checks an active roster for the employee and local detection date.
- CCTV acceptance window is shift start through shift start + grace period, inclusive at the grace boundary.
- A unique database constraint prevents duplicate attendance for one employee/date, including concurrent requests.
- This is a standalone test project. Review and map its table/column names to your production schema before merging it into the existing application.
