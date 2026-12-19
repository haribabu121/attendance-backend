require('dotenv').config();
const app = require('./app');
const pool = require('./db');
const port = Number(process.env.PORT || 5000);

(async () => {
  try {
    await pool.query('SELECT 1');
    console.log('PostgreSQL connected successfully.');
    app.listen(port, () => console.log(`CCTV attendance API running at http://localhost:${port}`));
  } catch (error) {
    console.error('PostgreSQL connection failed:', error.message);
    process.exit(1);
  }
})();
