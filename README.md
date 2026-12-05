# Smart Mess: pay-as-you-eat management system

Students are charged only for the meals they eat.

## Setup
1. Install Node.js 20.6 or newer and PostgreSQL.
2. Create a database: `createdb smart_mess` (or use pgAdmin).
3. Copy `.env.example` to `.env` and fill in your database password, a long JWT_SECRET and an admin password.
4. `npm install`
5. `npm run setup` (creates tables and the admin account)
6. `npm start`, then open http://localhost:3000

## Try it
1. Log in as admin and add today's meals.
2. In another tab, register a student.
3. As admin, add money to that student.
4. As the student, select **Show QR**.
5. As admin, scan the code (or paste it) within 60 seconds.

## API
| Method | Path | Who |
|---|---|---|
| POST | /api/auth/register, /api/auth/login | anyone |
| GET | /api/meals?date= | student, admin |
| POST, PUT, DELETE | /api/meals, /api/meals/:id | admin |
| GET | /api/students/profile, /api/students/qr?mealId= | student |
| GET | /api/attendance/history, /api/billing/monthly?month= | student |
| POST | /api/attendance/mark | admin |
| GET | /api/admin/students, /api/admin/dashboard?date=, /api/admin/report?month= | admin |
| PATCH | /api/admin/students/:id | admin |
| POST | /api/admin/students/:id/topup | admin |

## Not included yet
Online payments, login rate limiting, password reset, serving-time windows per meal.
The camera works on localhost; on another device it needs HTTPS.
Chart.js and the QR scanner load from a CDN, so they need internet access.
