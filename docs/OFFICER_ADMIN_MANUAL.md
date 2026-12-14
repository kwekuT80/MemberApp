# KSJI Commandery #500 — Officer & Administrator Operations Handbook

This operational handbook defines the standard operating procedures (SOPs) for Commandery officers with elevated permissions: **Registrar**, **Financial Registrar**, **Welfare Treasurer**, and **Super Administrator**.

---

## Table of Contents
1. [Role Hierarchy, Data Integrity & Privacy (Act 843)](#1-role-hierarchy-data-integrity--privacy-act-843)
2. [Registrar: Membership, Dossiers & Transfers](#2-registrar-membership-administration--dossiers)
3. [Governance, Jubilees & Exemplification Readiness](#3-governance-jubilees--exemplification-readiness)
4. [Broadcasts, Resolved Message Previews & SMS Queue](#4-broadcasts-resolved-message-previews--sms-queue)
5. [Financial Registrar: Rates, Billing & Carryover Law](#5-financial-registrar-rates-billing--carryover-law)
6. [Financial Registrar: Payments, Breakdown & Delinquency](#6-financial-registrar-payments-breakdown--delinquency)
7. [Welfare Treasurer: 5-Year Ledger, FIFO Arrears, Grid & Audit Pack](#7-welfare-treasurer-5-year-ledger-fifo-arrears-grid--audit-pack)
8. [Meetings, St. Bernadette School Venue & QR Attendance](#8-meetings-st-bernadette-school-venue--qr-attendance)
9. [Executive Audit Packs, Sanitized Audit Journals & Backups](#9-executive-audit-packs-sanitized-audit-journals--backups)

---

## 1. Role Hierarchy, Data Integrity & Privacy (Act 843)

| Role | Scope & Permissions | Restricted Surfaces |
| :--- | :--- | :--- |
| **`member`** | Personal `/me` portal, ID card, dues/welfare ledgers, MoMo receipt upload, check-in. | Cannot access Commandery `/registrar` routes or other members' records. |
| **`registrar`** | Member registration/approvals, dossiers, transfers, cohorts, governance/milestones, meetings, attendance, broadcasts, reports. | Cannot configure billing rates or post dues/welfare transactions. |
| **`financial_registrar`** | Assessment rates, annual billing runs, dues payment posting, MoMo approval, financial breakdown, delinquency, financial audit pack. | Cannot edit ritual exemplifications or welfare payouts. |
| **`welfare_treasurer`** | Welfare contributions, Jan–Dec grid, payouts & operational expenses, Pre-2022 opening balances, FIFO arrears, welfare audit pack. | Scoped to Welfare Scheme operations and welfare reports. |
| **`super_admin`** | Full access across Registry, Financials, Welfare, Governance, Communications, Audit Trails, and Database Vault. | Reserved for Worthy President & designated system administrators. |

### Non-Deletion & Exclusion Policy (Constitutional Rule)
> ⚠️ **NEVER DELETE `Deceased`, `Dismissed`, or `Transfer-Out` MEMBERS.**
> - Deceased brothers must remain permanently archived (`status = 'Deceased'` or `is_deceased = true`) for the Memorial Roll, Service Bio, and Commandery history.
> - All billing runs, delinquency trackers, welfare arrears calculations, active/inactive subscriber metrics, and broadcast/SMS targeting MUST exclude `Deceased`, `Dismissed`, `Transfer-Out`, and `System` records.

---

## 2. Registrar: Membership Administration & Dossiers

- **Member Roll & Approvals (`/registrar/members`, `/registrar/members/new`)**: Approve pending registrations by linking to existing roll records or onboarding new initiates; generate individual or batch ID cards (`/registrar/members/id-cards`).
- **Complete Dossier Management (`/registrar/members/[id]/dossier`)**: Maintain bio, exemplifications (`/exemplification`), uniform & military ranks (`/military`), family (`/family`), emergency contacts (`/emergency`), positions (`/positions`), Good Standing Certificate (`/certificate`, `/good-standing`), and Annual Dues Statement (`/statement`).
- **Historical Members & Transfers (`/registrar/historical-members`, `/registrar/transfers`)**: Archive Memorial Roll, deceased details, dismissed members, and outbound transfers cleanly.
- **Bulk Import (`/registrar/import`)**: Validate CSV/batch rosters against existing UUIDs and normalized names before importing.

---

## 3. Governance, Jubilees & Exemplification Readiness

- **Governance & Temples Hub (`/registrar/governance`)**, **Commandery Officers (`/registrar/officers`)**, **Worthy Presidents (`/registrar/presidents`)**, and **Initiation Cohorts (`/registrar/initiation-cohorts`)** maintain leadership terms, Board of Trustees (BOT) appointments, and cohort groupings.
- **Jubilees & Exemplifications Tracker (`/registrar/governance/milestones`)**:
  - **Same-Date Exemplification Groups**: Lists brothers exemplified into the same degree on the same date to assist with historical record reconstruction.
  - **Eligibility Rules Applied** (Active living brothers only):
    - **2nd & 3rd Degrees**: `>= 1 year` from initiation date.
    - **4th Degree (Chevalier)**: `>= 3 years` from **Date of 1st Uniform Use** (also tracks Noble brothers who subsequently acquire and begin using the military uniform).
    - **Noble Degree (5th / Nobles Temple)**: `>= 10 years` from **1st Uniform Use** OR `>= 15 years` from initiation/service. *(4th Degree is NOT a prerequisite for Noble Degree.)*
  - **Actions**: Prompt eligible brothers individually/in bulk or send a consolidated readiness alert to the **Board of Trustees (BOT)**.

---

## 4. Broadcasts, Resolved Message Previews & SMS Queue

- **Broadcasts Composer (`/registrar/communications/send`) & History (`/registrar/communications/history`)**:
  - Supports SMS and Email broadcasts with dynamic template variables (recipient name, balance, meeting details).
  - **True Resolved Message Preview**: Always inspect the resolved preview before enqueueing/sending—it renders **actual sample recipient names and values** (never raw `[Placeholder]` tags) so you can verify exact wording before delivery.
- **SMS Dispatch Queue (`/registrar/communications/queue`)**: Monitor pending/sent/failed dispatches, trigger queue processing, and inspect delivery status.
- **Notification Preferences (`/registrar/settings/notifications`)**: Configure commandery defaults (such as default meeting venue **St. Bernadette School**).

---

## 5. Financial Registrar: Rates, Billing & Carryover Law

- **Rates & Dues Engine (`/registrar/financials/rates`, `/registrar/financials/rates/history`)**:
  - Configure annual assessment rates per membership tier (e.g., in `2026`: Regular `GH₵ 1,050.00`, Social `GH₵ 700.00`, Student `GH₵ 350.00`, New Initiate `GH₵ 525.00`; in `2025`: Regular `GH₵ 1,000.00`).
  - **Age-Based Concessions**: `<70` = 100%, `70–74` = 25% discount, `75–79` = 50% discount, `80+` = 100% exempt (`GH₵ 0.00`).
- **Mathematical Carryover Law**:
  $$\text{Starting Balance}_{(Y+1)} = \text{Starting Balance}_{(Y)} + \text{Annual Assessment}_{(Y)} - \text{Total Payments}_{(Y)}$$
- **Billing Execution**: Excludes `Deceased`, `Dismissed`, and `Transfer-Out` members automatically while preserving archived balances (`docs/FINANCIAL_ASSESSMENT_DATABASE_ARCHITECTURE.md`).

---

## 6. Financial Registrar: Payments, Breakdown & Delinquency

- **Payment Posting & MoMo Verification (`/registrar/financials/payments`, `/registrar/financials/verify`)**: Log cash/bank/MoMo installments or approve uploaded member MoMo receipts with screenshots.
- **Member Financial Overview (`/registrar/financials/members`)**: View Table or Infographic Dashboard standings across all billed members.
- **Monthly & Yearly Collections Breakdown (`/registrar/financials/breakdown`)**: Separates regular Annual Dues from **Voluntary Relief Appeals** (e.g., *Flood Victims*, *Dansoman Market Fire*) and displays expandable monthly payment logs.
- **Delinquency & Executive Reports (`/registrar/financials/delinquency`, `/registrar/reports`, `/registrar/reports/dues-statements`, `/registrar/reports/good-standing`)**: Group delinquent accounts by aging brackets and generate bulk/individual statements.

---

## 7. Welfare Treasurer: 5-Year Ledger, FIFO Arrears, Grid & Audit Pack

See `docs/WELFARE_DATABASE_ARCHITECTURE.md` for full schema and audited baseline (`2022–2026`).

- **Welfare Scheme Hub (`/registrar/welfare`)**: Summary cards link directly to URL-filtered views (e.g., `?tab=benefits&year=2026` for `View 2026 Payouts`, `?year=2026` for `View 2026 Dues Ledger`, `?tab=expenses` for `Operational Expenses`).
- **Contributions Ledger (`/registrar/welfare/contributions`)**: Filter by year (`2022–2026`), search members/references, log monthly contributions (`GH₵ 25.00/mo`), export filtered CSVs, or reclassify miscategorized payments to Assessment Dues.
- **Disbursements & Operational Expenses (`/registrar/welfare/disbursements`, `/registrar/welfare/categories`)**: Separate **Constitutional Member Benefits** (bereavement, medical, nuptial, childbirth, distress) from **Operational & Admin Expenses** (recorded against *Commandery Welfare Operational Account*).
- **Welfare Arrears Matrix & Pre-2022 Balances (`/registrar/welfare/arrears`)**:
  - Applies strict **3-Tier FIFO** (`Pre-2022 Opening` → `2022–Prior Year` → `Current Year`).
  - Displays simple single-figure calculator columns (*Pre-2022*, *2022–2025*, *Current Year*, *Total Indebtedness*, *Current Year Paid*, *Ending Arrears*) plus clickable per-member FIFO breakdown modals and Pre-2022 opening balance editors.
  - Automatically applies **80+ Senior Exemptions** and excludes non-active members from arrears lists while retaining historical contributions in the fund balance.
- **Jan–Dec Monthly Grid & Cashflow (`/registrar/welfare/breakdown`)**:
  - **Member Jan–Dec Grid**: Physical-notebook aligned 12-month matrix (`Jan–Apr | May–Dec`) with monthly column totals, filter pills, and CSV export.
  - **Multi-Year & Monthly Cashflow**: Year-by-year summary (`2022–2026`) and expandable monthly inflows/outflows drilldown.
- **Physical Ledger Import SOP**: Always count rows independently down the right-hand page (`MAY–DEC`) from Row #1 to avoid center-spine vertical row shift misattribution.

---

## 8. Meetings, St. Bernadette School Venue & QR Attendance

- **Schedule & Configure Meetings (`/registrar/meetings`)**: Default venue is **St. Bernadette School** (configurable per event), with GPS geofence coordinates and radius (`100m–150m`).
- **Live Scanner & Metrics (`/registrar/meetings/[meetingId]/scan`, `/registrar/meetings/metrics`, `/registrar/attendance/reports`)**: Track GPS check-ins, scan member Digital ID QR codes at the entrance, mark manual check-ins, approve/decline excuse requests, and export attendance registers.

---

## 9. Executive Audit Packs, Sanitized Audit Journals & Backups

- **Executive Audit Packs (`/registrar/financials/audit-pack`, `/registrar/welfare/audit-pack`)**: Printable soft-copy reconciliation packs carrying the official electronic validity notice (**`Valid without physical signature`** — physical signatures are not required).
- **Sanitized Audit Trails (`/registrar/financials/audit`, `/registrar/welfare/audit`)**:
  - Display **Officer Full Name** (`Executed By`), action badge, target member, and plain-English **Journal Summary / Previous vs. Recorded Details**.
  - Raw database table IDs (UUIDs), internal schema column names, and raw JSON payloads are **never exposed** in the UI, printouts, or CSV exports.
- **Database Vault & Backups (`/registrar/backup`)**: Download verified snapshots or trigger administrative backups.

---

*KSJI Commandery #500 Administration System — Official Soft-Copy Operations Handbook.*
