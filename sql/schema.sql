CREATE TABLE IF NOT EXISTS shifts (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  grace_period_minutes INTEGER NOT NULL DEFAULT 0 CHECK (grace_period_minutes >= 0),
  status BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS employees (
  id BIGSERIAL PRIMARY KEY,
  employee_code VARCHAR(50) NOT NULL UNIQUE,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100),
  status BOOLEAN NOT NULL DEFAULT TRUE,
  shift_id BIGINT REFERENCES shifts(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS cameras (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  camera_code VARCHAR(50) NOT NULL UNIQUE,
  location VARCHAR(200),
  status BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS employee_rosters (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  roster_date DATE NOT NULL,
  shift_id BIGINT REFERENCES shifts(id) ON DELETE SET NULL,
  shift_start_time TIME NOT NULL,
  shift_end_time TIME NOT NULL,
  grace_period_minutes INTEGER NOT NULL DEFAULT 0 CHECK (grace_period_minutes >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (employee_id, roster_date)
);

CREATE INDEX IF NOT EXISTS idx_employee_rosters_employee_date
  ON employee_rosters(employee_id, roster_date) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS attendance (
  id BIGSERIAL PRIMARY KEY,
  emp_id BIGINT NOT NULL REFERENCES employees(id),
  attendance_date DATE NOT NULL,
  in_time TIMESTAMPTZ NOT NULL,
  out_time TIMESTAMPTZ,
  camera_id BIGINT REFERENCES cameras(id),
  source VARCHAR(30) NOT NULL DEFAULT 'CCTV',
  shift_source VARCHAR(20) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_attendance_employee_date UNIQUE (emp_id, attendance_date)
);
