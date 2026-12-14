# KSJI Commandery 500 — Welfare Scheme Database & Accounting Architecture

## 1. Executive Summary & Purpose
This document serves as the official, permanent architectural specification and audited baseline for how **KSJI Commandery #500 Welfare Scheme** contributions, pre-2022 opening arrears, monthly rate configurations, constitutional benefit payouts, operational expenses, and FIFO arrears allocations are structured, calculated, and stored in Supabase.

Whenever new physical welfare ledger sheets, monthly payments, opening balances, or benefit disbursements are logged or audited, this guide defines the exact database contracts, mathematical allocation rules, and reconciliation protocols to guarantee cent-for-cent accuracy.

---

## 2. Core Database Schema & Architecture

### A. `welfare_contributions` (Monthly & Installment Contributions Ledger)
Stores every member welfare contribution row imported from the physical ledger (`LEDGER-USER-VERIFIED-YYYY`) or recorded directly via the Welfare Treasurer / App UI.

| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `uuid` (PK) | Unique contribution row identifier |
| `member_id` | `uuid` (FK) | References `members.id` |
| `amount` | `numeric` | Amount paid in `GH₵` (typically `25.00` per month or lump-sum multiple) |
| `payment_date` | `date` | Receipt date (`YYYY-MM-01` for bulk ledger imports; exact receipt date for live treasurer entries) |
| `period_year` | `integer` | Calendar year credited (`2022`, `2023`, `2024`, `2025`, `2026`, …) |
| `period_month` | `integer` | Month index (`1–12`, nullable for lump sums) |
| `payment_method` | `text` | `'cash'`, `'mobile_money'`, `'bank_transfer'`, or `'cheque'` |
| `reference_no` | `text` | Bulk-imported historical ledger entries use `'LEDGER-USER-VERIFIED-YYYY'`; live entries hold receipt/MoMo refs or `NULL` |
| `notes` | `text` | Optional clarification notes |
| `recorded_by` | `uuid` | Officer user ID |
| `commandery_id` | `uuid` | Optional commandery scope (`NULL` for Commandery 500 default) |
| `created_at` / `updated_at` | `timestamptz` | Row timestamps |

---

### B. `welfare_opening_balances` (Pre-2022 Brought-Forward Arrears)
Anchors historical pre-2022 arrears (`as_of_year = 2022`) owed prior to digital inception (`Jan 2022`) so subsequent payments settle legacy debt first under strict FIFO.

| Column | Type | Description |
| :--- | :--- | :--- |
| `member_id` | `uuid` (PK, FK) | References `members.id` (`ON DELETE CASCADE`) |
| `opening_arrears` | `numeric(10,2)` | Positive opening balance owed entering `Jan 2022` (`>= 0`) |
| `as_of_year` | `integer` | Fixed anchor year (`2022`) |
| `notes` | `text` | Context (e.g., `"Paid up to May 2020"`) |
| `updated_by` | `uuid` | Officer user ID |
| `created_at` / `updated_at` | `timestamptz` | Audit timestamps |

---

### C. `welfare_contribution_rates` (Monthly Rate Configuration)
Defines the official monthly welfare contribution rate per calendar year (`fallback default = GH₵ 25.00/month`).

| Year | Monthly Rate | Annual Equivalent (12 mos) | Notes / Status |
| :---: | :---: | :---: | :--- |
| **2022–2024** | GH₵ 25.00 | GH₵ 300.00 | Historical default fallback (`defaultMonthlyRate = 25.00`) |
| **2025** | GH₵ 25.00 | GH₵ 300.00 | Configured in `welfare_contribution_rates` |
| **2026** | GH₵ 25.00 | GH₵ 300.00 | Active rate (`GH₵ 25.00/month`) |

---

### D. `welfare_disbursements` & `welfare_categories` (Outflows: Benefits vs. Operational Expenses)
Tracks all outflows from the Welfare Fund. Operational expenses are paid against the dedicated system entity (`member_id = 'f0000000-0000-0000-0000-000000000000'`) and classified automatically by category keyword (`operational`, `logistics`, `printing`, `stationery`, `bank`, `fee`, `charge`).

- **11 Active Constitutional Benefit Categories (`welfare_categories`)**:
  - *Member Bereavement* (`GH₵ 2,000`), *Child Bereavement (Above 18 yrs - Primary)* (`GH₵ 1,000`), *Member in Distress (Disaster / Theft / Fire)* (`GH₵ 1,000`), *Spouse Bereavement* (`GH₵ 1,000`), *Job Loss Relief Payment* (`GH₵ 600`), *Nuptial / Holy Matrimony Wedding* (`GH₵ 600`), *Parent Bereavement* (`GH₵ 600`), *Cadet Bereavement* (`GH₵ 500`), *Child Bereavement (Above 18 yrs - Subsequent)* (`GH₵ 400`), *Sick & Aged Medical Aid* (`GH₵ 400`), *Child Birth* (`GH₵ 300`).

---

### E. `welfare_audit_log` (Immutable Audit Trail)
Tracks every add, edit, delete, rate change, category change, and opening balance change (`action`, `entity_type`, `entity_id`, `member_id`, `old_values`, `new_values`, `changed_by`, `changed_at`).

---

## 3. Eligibility, Effective Start & 3-Tier FIFO Allocation Laws

Implemented in [`ksji-logic.ts`](file:///c:/App/MemberApp/web/src/lib/utils/ksji-logic.ts) (`isEligibleWelfareMember`, `calculateExpectedWelfare`, `allocateWelfareArrearsFIFO`):

### A. Member Eligibility & Exemptions
1. **Excluded Non-Active / System Accounts**: `Deceased`, `Dismissed`, `Transfer-Out`, `System`, or rows with `is_deceased = true` / `date_of_death` / `date_of_dismissal` / `transfer_to` are excluded from active subscriber metrics and billing. Historical contributions (e.g., dismissed brothers *Lambert Dotse* and *Rexford Skues*) remain retained in `welfare_contributions` for fund integrity.
2. **Senior `80+` Exemption**: Active brothers whose `currentYear - birthYear >= 80` have `expectedCumulative = 0`, `expectedCurrentYear = 0`, and `cumulativeArrears = 0`. (7 active brothers exempt in 2026: *Gregory Meenu*, *John Prah*, *Lawrence Bonzoe*, *Paul Amati*, *Francis Dadzie*, *John Coleman*, *Oscar Bongne*.)
3. **Effective Start Date Resolution (`effectiveStartYear`, `effectiveStartMonth`)**:
   - If `openingPre2022Arrears > 0` or `date_joined < 2022`: starts **Jan 2022** (`genesis_2022`).
   - Otherwise, takes the **earlier** of `date_joined` (`>= 2022`) and the member's earliest appearance in `welfare_contributions` (`earliest_welfare_ledger`).

### B. 3-Tier FIFO Carryover & Allocation Law
All cash collected (`totalPaid`) settles obligations strictly **oldest-first (FIFO)**:
1. **Tier 1 — Pre-2022 Opening Arrears** (`pre2022Opening`) settled **first**.
2. **Tier 2 — 2022 through Prior Year** (`past2022ToLastExpected`) settled **second**.
3. **Tier 3 — Current Year Assessment** (`expectedCurrentYear`) settled **third**.

### C. Simple Calculator Indebtedness Check (Arrears Matrix)
For transparent member statements on `/registrar/welfare/arrears` and `/me/welfare`:
$$\text{Total Indebtedness} = \text{Pre-2022 At Start of Year} + \text{2022–(Y-1) Opening} - \text{Prior Credit Carried In} + \text{Current Year Expected}$$
$$\text{Ending Cumulative Arrears} = \max\left(0,\ \text{Total Indebtedness} - \text{Current Year Paid}\right)$$

---

## 4. Audited Database Baseline (As of December 14, 2026)

All 12 handwritten physical welfare ledger sheets (`2022` rows 1–68, `2023` rows 1–71, `2024` rows 1–78, `2025` rows 1–72, `2026` rows 1–72) were audited line-by-line against Supabase:

### A. Five-Year Contributions Baseline (`welfare_contributions`)
| Year | Total Rows | Ledger Import Rows (`LEDGER-USER-VERIFIED`) | Live / Manual Rows | Total Collected (`GH₵`) | Distinct Contributors |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **2022** | 556 | 556 (`GH₵ 13,895.00`) | 0 (`GH₵ 0.00`) | **GH₵ 13,895.00** | 50 |
| **2023** | 534 | 534 (`GH₵ 13,315.00`) | 0 (`GH₵ 0.00`) | **GH₵ 13,315.00** | 46 |
| **2024** | 542 | 542 (`GH₵ 13,550.00`) | 0 (`GH₵ 0.00`) | **GH₵ 13,550.00** | 49 |
| **2025** | 443 | 423 (`GH₵ 10,555.00`) | 20 (`GH₵ 500.00`) | **GH₵ 11,055.00** | 42 |
| **2026** | 281 | 230 (`GH₵ 5,725.00`) | 51 (`GH₵ 7,147.00`) | **GH₵ 12,872.00** | 43 |
| **TOTAL** | **2,356** | **2,285 (`GH₵ 57,040.00`)** | **71 (`GH₵ 7,647.00`)** | **GH₵ 64,687.00** | — |

> **Historical Dismissed Member Credits Retained**: *Lambert Dotse* (`GH₵ 550.00`: 2022=`300`, 2023=`250`) and *Rexford Skues* (`GH₵ 70.00`: 2022=`70`).

### B. Outflows & Net Reserve Baseline (`welfare_disbursements`)
| Year | Member Benefits | Operational Expenses | Combined Outflows |
| :---: | :---: | :---: | :---: |
| **2024** | 7 payouts (`GH₵ 6,650.00`) | 2 entries (`GH₵ 1,202.00`) | GH₵ 7,852.00 |
| **2025** | 7 payouts (`GH₵ 3,700.00`) | 2 entries (`GH₵ 1,002.00`) | GH₵ 4,702.00 |
| **2026** | 6 payouts (`GH₵ 5,200.00`) | 0 entries (`GH₵ 0.00`) | GH₵ 5,200.00 |
| **TOTAL** | **20 payouts (`GH₵ 15,550.00`)** | **4 entries (`GH₵ 2,204.00`)** | **24 entries (`GH₵ 17,754.00`)** |

- **Net Welfare Fund Balance**: `GH₵ 64,687.00 - GH₵ 17,754.00` = **`GH₵ 46,933.00`**
- **Opening Balances (`welfare_opening_balances`)**: `1` record (*Rutilus Eugene Johnson*, `GH₵ 475.00`, `as_of_year = 2022`).
- **Audit Log (`welfare_audit_log`)**: `105` logged audit events.

### C. Key Reconciliation Corrections Applied (Dec 14, 2026)
During the physical ledger vs. Supabase reconciliation:
- Removed erroneous 2022 bulk-import credits caused by the physical book spine shift and row misreads: *Rutilus Eugene Johnson* (`-300`), *Francis Dadzie* (`-300`), *Paul Korsi Amati* (`-200`, retained `JAN–APR = 100`), *John Kinsley Prah* (`-300`), and 2023 *Julius Saviour K. Mensah* (`-300`).
- Added missing verified ledger months: 2024 *Collins Kwasi Boadi* (`+25` Oct), 2024 *Michael Selorm Cudjoe* (`+250` Jan–Oct), 2025 *Ernest Kofi Hagan* (`+100` Jul–Oct), and 2026 *Victor Amefu* (`+50` Sep–Oct).
- Kept *Francis Selawoka* (`2025 = GH₵ 300.00`) and *Jeffrey Selawoka* (`2025 = GH₵ 200.00`) per confirmed treasurer records (overriding the handwritten 2025 surname swap).

---

## 5. Standard Operating Protocol for Future Welfare Ledger Imports
1. **Beware the Physical Notebook Spine Shift**: In double-page spreads (`JAN–APR` left, `MAY–DEC` right), ruled lines across the center binding are frequently offset vertically by **up to 1 full row**. Always count rows **down from Row #1 on the right-hand page** independently — never read straight horizontally across the spine!
2. **Respect Split Cell Entries**: Entries like `5 + 20`, `10 + 15`, or `+20 +5` inside a single month cell represent two installments summing to `GH₵ 25.00`, unless partial (`+20` alone or `10` alone).
3. **Preserve Post-Import Treasurer Entries**: When checking `2026+` sheets, always check non-`LEDGER-USER-VERIFIED` rows (`reference_no IS NULL` or receipt numbers) first so live treasurer receipts are never double-counted or overwritten.
4. **Always Audit Log & Back Up**: Every bulk correction must write a JSON backup of affected rows and insert `welfare_audit_log` entries (`contribution_add` / `contribution_delete`).
