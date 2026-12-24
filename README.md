# Trash2Cash

Trash2Cash is a premium full-stack recycling service platform. Users can register, submit recyclable waste bags, schedule pickups, track pickup status, earn points, view rewards, and manage their profile. Admins control plans, pricing, categories, service areas, trucks, bookings, users, notifications, rewards rules, and analytics from a database-driven dashboard.

## Tech Stack

- Frontend: HTML, CSS and browser JavaScript modules
- Backend: Node.js + Express
- Database: SQL Server
- Auth: JWT + bcrypt password hashing

## Project Structure

```text
backend/
  src/
    config/
    controllers/
    middleware/
    routes/
    services/
    utils/
database/
  schema.sql                 # SQL Server tables and relationships
  seed.sql                   # Initial data
  cash_rewards_migration.sql
  migrations/                # Updates for existing databases
frontend/HTML-CSS-JavaScript/
  index.html                 # Navigation and page container
  styles.css                 # Dark and light themes, responsive layout
  assets/                    # Sustainability icons
  javascript/
    app.js                   # Routing and navigation
    common.js                # API calls, session and page helpers
    home.js                  # Home and plans
    account.js               # Login, registration and profile
    booking.js               # Bags, booking and tracking
    dashboard.js             # Activity, notifications and leaderboard
    rewards.js               # Vouchers, donations and history
    admin.js                 # Admin forms and pickup management
backend/web.js               # Serves the website on port 5173
shared/                      # Maps link validation used by the frontend and backend
scripts/                     # Local launcher
```

## Setup

1. Install dependencies:

```bash
npm run install:all
```

2. Create the database in SQL Server, then run these scripts in order for a new database:

```text
database/schema.sql
database/seed.sql
database/cash_rewards_migration.sql
database/migrations/2026-12-10-business-constraints.sql
database/migrations/2026-12-13-partner-vouchers.sql
```

For an existing database, apply `database/migrations/2026-12-10-business-constraints.sql`. SQL Server validates existing rows and rolls back the migration if they violate a rule.

For an existing database that needs the wallet tables, run `database/cash_rewards_migration.sql` to add the cash wallet and points-conversion ledger.

3. Configure backend environment:

```bash
copy backend\.env.example backend\.env
```

The sample uses Windows Authentication and the local default SQL Server instance (`localhost`). Set `Server` in `DB_CONNECTION_STRING` to your actual instance name if you use a named instance.

To send welcome emails after registration, configure Brevo transactional email settings in `backend/.env`:

```bash
BREVO_API_KEY=your-brevo-api-key
BREVO_SENDER_EMAIL=verified-sender@example.com
BREVO_SENDER_NAME=Trash2Cash
BREVO_SANDBOX=false
```

`BREVO_SENDER_EMAIL` must be a sender verified in Brevo. Set `BREVO_SANDBOX=true` when you want to test the API call without delivering the email.

4. On Windows, double-click `Run Trash2Cash.bat`. It starts both apps and opens the browser when they are ready. Press Ctrl+C in the launcher window to stop them. Plan selection is currently unavailable.

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5002/api`

## Default Accounts

Seeded admin:

- Email: `admin@trash2cash.local`
- Password: `Admin@12345`

Use the registration page to create a member account for the demo.

## Circle Catcher Video Tracking

There is a standalone OpenCV utility for annotating a video with a detected circle
and bounding boxes around small moving objects that touch or catch it.

```bash
python vision/track_circle_catchers.py --input input.mp4 --output annotated.mp4
```

To inspect the video first and print suggested tuning values:

```bash
python vision/track_circle_catchers.py --input input.mp4 --output annotated.mp4 --calibrate-only
```

If the circle is detected incorrectly, pass the printed or manually measured circle
position:

```bash
python vision/track_circle_catchers.py --input input.mp4 --output annotated.mp4 --circle 320,240,45
```

Or restrict the circle search area:

```bash
python vision/track_circle_catchers.py --input input.mp4 --output annotated.mp4 --circle-roi 100,80,450,350
```

Useful tuning options:

- `--circle`: fixed circle as `x,y,r`.
- `--circle-roi`: search area for the circle as `x,y,w,h`.
- `--min-area` and `--max-area`: size range for the small objects. If omitted, they are estimated from the video size.
- `--touch-margin`: extra pixels around the circle counted as catching/touching. If omitted, it is estimated from the circle radius.
- `--detect-all`: draw all small moving objects instead of only objects near the circle.
- `--inside-circle`: track objects anywhere inside/touching the circle. By default, only objects on the circle boundary/rim are tracked.
- `--show`: preview the annotated video while it is being processed.

## Database-Driven Rules

Core business values are stored in `System_Settings`, including:

- minimum bag weight
- bonus points for multiple categories
- weekly consistency bonus
- ideal weight bonus
- ideal weight target and tolerance

Members can use points for partner vouchers and tree donations. Cash conversion is currently unavailable.

Plans, plan limits, prices, category point rates, active service areas, trucks, and assignments are all editable through admin APIs and the admin dashboard.

## API Highlights

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/plans`
- `GET /api/categories`
- `POST /api/bags`
- `POST /api/bookings`
- `GET /api/bookings/track/:id`
- `GET /api/admin/overview`
- `PUT /api/admin/settings`
- `POST /api/admin/notifications`

## Notes

- Run SQL scripts in order: schema first, seed second.
- SQL Server must allow TCP connections.
- Set a strong `JWT_SECRET` before production use.

## Software Testing

From the folder containing the root `package.json`, run `npm test` for the boundary and validation tests. To include the HTTP and SQL Server integration workflow, use the seeded local database and run these PowerShell commands:

```powershell
$env:RUN_SQL_TESTS = '1'
npm test
Remove-Item Env:RUN_SQL_TESTS
```

The integration suite starts an API on an available loopback port. It creates a temporary member and offer and removes their records when finished. The test verifies that checkout is unavailable and disables welcome email.

| Scenario | Expected outcome |
| --- | --- |
| SQL integer overflow, unknown date, 24:00, empty pickup, invalid discount | HTTP 400 |
| A regular member opens an admin endpoint | HTTP 403 |
| Two requests compete for the last bag allowance | One bag is accepted |
| Two requests reserve the same bag | One booking is created |
| Scheduled pickup jumps straight to completed | HTTP 400 |
| Assigned pickup goes in transit and then completes | Weight and earned points appear once |
| A confirmed redemption is cancelled twice | The balance is refunded once |
| An administrator attempts to cancel a fulfilled redemption | HTTP 400 |
| Direct SQL writes try a negative balance, invalid time or second active subscription | SQL Server rejects the write |
