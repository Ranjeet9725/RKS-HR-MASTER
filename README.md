# RKS HR MASTER

**Live site:** https://rks-hr-master.vercel.app  (login ID: `Ranjeet_admin_hr`)

**SMART MANAGEMENT. COMPLETE CONTROL.**
HR and salary web app for Ranjeet Kumar Sharma. Staff, attendance, leave, salary with formula, salary sheet, loan/advance, staff ledger, HR letters, shifts, reports, Tally voucher XML, Google Sheets, WhatsApp bot (off by default), staff self-service portal.

Stack: Next.js 15 + React + TypeScript + Tailwind, PostgreSQL + Prisma, pdf-lib (PDF), exceljs (Excel), CSV.

---

## 1. First time setup (Windows)

Needs **Node.js 20 or newer** (https://nodejs.org). Open PowerShell in this folder:

```powershell
npm install
npm install-scripts approve @embedded-postgres/windows-x64 @prisma/client @prisma/engines esbuild prisma
npm rebuild
npm run setup        # creates .env with random secrets + demo password, generates Prisma client
```

Start the bundled PostgreSQL (keep this window open; data is saved in `.pgdata`):

```powershell
npm run db:start
```

In a **second** PowerShell window:

```powershell
npm run db:migrate   # creates the tables
npm run db:seed      # demo company "RKS Demo Industries" with 8 staff
npm run dev          # open http://localhost:3000
```

### Logins (demo)
| Login ID | Role |
|---|---|
| `Ranjeet_admin_hr` (or `admin@rks.local`) | Super Admin |
| `hr@rks.local` | HR Admin |
| `accounts@rks.local` | Accountant |
| `staff@rks.local` | Staff (portal) |

The demo password is in `.env` → `SEED_PASSWORD`. **Change it after the first login** (Account → Change password), or set your own from the terminal:

```powershell
npm run set-password -- Ranjeet_admin_hr
```

(It asks for the new password; nothing is saved in any file.)

### Own PostgreSQL instead of the bundled one
Install PostgreSQL 14+, create a database and user, then put it in `.env`:
`DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/rks_hr?schema=public"` and run `npm run db:migrate` + `npm run db:seed`. You then don't need `npm run db:start`.

---

## 2. Run as a website (production)

```powershell
npm run build
npm run start        # port 3000
```

- Put it behind HTTPS (IIS / Nginx / Caddy reverse proxy, or a host like Railway/Render with a managed PostgreSQL).
- Set `APP_URL` to the public address (used in password reset links) and a long random `AUTH_SECRET`.
- Take a daily backup (Backup / Restore page, or `pg_dump`).

---

## 3. Environment variables (`.env`)

| Variable | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL connection (main database, the master copy of all data) |
| `LOCAL_PG_PASSWORD` | password of the bundled local PostgreSQL |
| `AUTH_SECRET` | signs login sessions - long random text |
| `SEED_PASSWORD` | demo users' password (seed only) |
| `APP_URL` | public URL of the app |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEET_ID` | Google Sheets sync (optional) |
| `TALLY_ALLOW_LIVE` | `false` = Tally dry run only (default) |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_BASE` | WhatsApp bot (optional) |

`.env` holds secrets - never share or upload it. `.env.example` is the template.

---

## 4. Google Sheets (data copy into your own Google account)

PostgreSQL stays the master; the sheet gets a copy (Staff, Attendance, Leave, Payroll, Payments, Advances). Passwords are never sent and Aadhaar is masked.

1. Log in to **console.cloud.google.com** with your Google account → create a project.
2. *APIs & Services → Library* → enable **Google Sheets API**.
3. *APIs & Services → Credentials → Create credentials → Service account* → create → open it → *Keys → Add key → JSON*. A JSON file downloads.
4. From that JSON copy `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`, and `private_key` → `GOOGLE_PRIVATE_KEY` (keep it in double quotes with the `\n`).
5. In Google Drive (same Gmail) create a new **Google Sheet**. Click **Share** → add the service-account email as **Editor**.
6. The sheet ID is the long part of the sheet's link: `docs.google.com/spreadsheets/d/`**`THIS_PART`**`/edit`. Put it in `GOOGLE_SHEET_ID` or in **Settings → Google Sheet ID**.
7. Restart the app → **Google Sheets** page → *Sync now*.

---

## 5. TallyPrime vouchers

- **Tally Vouchers** page: choose month → *Prepare* → check the XML preview → *Export XML* (import it in Tally: Gateway → Import → Vouchers). This is the default **dry run** - nothing is sent to Tally.
- Each salary / payment / advance gets exactly one voucher (duplicate prevention). Errors are shown per voucher and can be retried.
- Ledger names: **Integrations → Ledger mapping** (must match ledgers in your Tally company).
- **Live posting** (optional) needs all of: `TALLY_ALLOW_LIVE=true` in `.env`, *Live posting* switched on and the Tally URL in Integrations (TallyPrime: F1 Help → Settings → Connectivity → Client/Server = Both, port 9000), and typing `POST` to confirm.
- **Testing:** run `npm run mock:tally` and use URL `http://localhost:9900`. Do not test against your real Tally company.

---

## 6. WhatsApp bot (off until you switch it on)

When on, every save (leave applied/approved, salary generated, payment, advance/loan, new staff) sends a message to the staff's saved mobile number and to the admin numbers; documents and letters can be sent from **Documents / WhatsApp** and **HR Letters**; staff sign-up OTP goes on WhatsApp.

1. Create a Meta developer app at **developers.facebook.com** → add **WhatsApp** → add and verify your business phone number.
2. Copy the **permanent access token** → `WHATSAPP_TOKEN`, and the **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`. Restart the app.
3. **Integrations → WhatsApp**: switch *Enabled* on, add admin numbers (with 91), optionally an approved template name. Keep *Live* off first - messages are only logged (dry run) in **Documents / WhatsApp → Message log**. Use *Send test*, then switch *Live* on.
4. Meta only allows free-form messages within 24 h of the person messaging you; for other messages use an approved template with one `{{1}}` parameter.

---

## 7. Staff sign-up with OTP (500+ staff)

**Integrations → OTP sign-up** on. Staff open **Login → Staff sign-up (OTP)**, enter the mobile number saved in Staff Master, get the OTP, set a password; their login ID is the mobile number.
- WhatsApp live → OTP goes to the staff on WhatsApp.
- WhatsApp off → OTP goes to the HR admin's notification bell; HR tells it to the staff (valid 10 minutes).
Staff see only their own attendance, salary slips, leave (apply/cancel), balance and letters at `/portal`.

---

## 8. Main features

- **Staff Master**: auto staff ID, documents, Aadhaar shown only to permitted roles, thumb no., Bank/Cash, group, contractor, shift, bulk import (CSV/Excel template) and export, salary increment history (old / increment / new).
- **Shifts / Groups / Contractors**: each shift has its own timing, weekly off(s), work hours, OT rate (x1 / x1.5 / x2), per-day basis (days in month / 26 / 30), paid weekly off/holiday for daily wage. Rules order: staff's shift → group's shift → contractor's shift → default shift → company weekly off.
- **Attendance**: daily marking + monthly register, OT hours, filters by department / group / contractor, weekly off per staff.
- **Leave**: apply, approve/reject, balances, PDF form.
- **Salary Sheet Entries**: per month Addi, late in / early out cut with note, other cut, remark - used when salary is generated.
- **Payroll**: bulk / single run, no duplicate salary for the same staff and month, formula on screen and on the slip PDF, paid / partial / unpaid, loan & advance recovery (monthly cut editable per loan; override per salary).
- **Reports**: Salary Sheet (your column order: Thum, Sr no, Name, Group, Sunday On/Off, Month day, Duty hours, Bank/Cash, Salary, Working day, Salary amt, Prev m salary, Addi, Less, Amount, Advance, Total, OT, OT amount, Payable, Paid, Date, Entry, Tally amount, Remark, Old salary, Inc, New salary), salary register, attendance, leave, payments, advances, ledger - PDF / Excel / CSV / print.
- **HR Letters & Forms**: joining, appointment, termination, overtime form, warning, experience, increment, notice/new rules + your own formats with blanks; letterhead with logo; PDF/print; WhatsApp.
- **Backup / Restore**, activity log, multi-company, notifications, global search, dark/light mode.

### Shortcut keys
`Ctrl+K` search · `Ctrl+N` new · `Ctrl+S` save · `Ctrl+P` print · `Ctrl+E` Excel export · `?` help
`Alt+D` dashboard · `Alt+S` staff · `Alt+A` attendance · `Alt+L` leave · `Alt+P` payroll · `Alt+R` reports · `Alt+T` Tally · `Alt+W` documents/WhatsApp · `Alt+F` HR letters · `Alt+H` shifts · `Alt+B` backup

### Roles
Super Admin (everything), HR Admin, Accountant, Staff. Permissions per role can be changed in **Users & Roles → Permissions**. Admin can set or reset any user's password and username there.

---

## 9. Tests

```powershell
npm test            # payroll formulas, shift rules, duplicate salary, payments, ledger, leave, Tally (mock), Sheets safety, backup
npm run typecheck
```

Tests run on a separate database `rks_hr_test` (created by `npm run db:start`), never on your real data.
