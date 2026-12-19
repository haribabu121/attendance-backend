const express = require('express');
const cors = require('cors');
const cctvAttendanceRoute = require('./routes/cctvAttendance');

const app = express();
app.use(cors());
app.use(express.json());
app.get('/health', (_req, res) => res.json({ success: true, message: 'CCTV attendance API is running.' }));
app.use('/', cctvAttendanceRoute);
module.exports = app;
