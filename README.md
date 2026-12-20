# RangYar — Integrated Warehouse & Operations Platform

RangYar is a Persian-first, RTL web application for managing multi-warehouse inventory, barcode operations, sales orders, delivery workflows, accounting indicators, and audit history for a large paint manufacturer.

> Current status: **working MVP with PostgreSQL workflow**. The release includes authenticated order operations, warehouse-level access control, reservations, accounting journal entries, invoices, and PDF documents. Production deployment still requires operational hardening, monitoring, backups, and external integrations.

## Repository name

Recommended repository name:

```text
rangyar-integrated-warehouse
```

Other good alternatives:

- `paint-warehouse-management`
- `rangyar-erp`
- `multi-warehouse-operations`

## Current MVP capabilities

- Persian RTL dashboard for management and operations
- Product catalog with SKU, barcode, category, unit, price, and reorder point
- Multiple warehouses and hierarchical storage locations
- Live inventory view with reserved and sellable quantities
- Warehouse documents for purchase receipts, sales issues, sales returns, and transfers
- Validation that prevents issuing more sellable stock than available
- Barcode lookup API supporting barcode and SKU scans
- Sales order registration with customer, destination, driver, and delivery ETA fields
- Basic accounting dashboard for revenue, gross profit, receivables, and payables
- Operational reports for warehouse status, reorder warnings, and delivery indicators
- Append-oriented audit log for important operations
- PostgreSQL persistence with JSON fallback when `DATABASE_URL` is not configured
- Role-based authentication and warehouse-level data filtering
- Order status workflow, transactional stock reservations, invoices, delivery documents, and PDF invoice output
- FEFO reservation selection that excludes expired inventory
- Proof-of-delivery records with receiver and delivery note
- Double-entry journal entry and general-ledger API foundation

## Technology

- Node.js 18+
- Native Node.js HTTP server
- Vanilla JavaScript frontend
- HTML and CSS with responsive RTL layout
- PostgreSQL via `pg` for the production-shaped data path
- `dotenv` for local configuration and `pdfkit` for invoice PDFs
- JSON file persistence in `data.json` only when PostgreSQL is unavailable

## Database foundation

The server uses PostgreSQL whenever `DATABASE_URL` is configured; otherwise it falls back to `data.json` for limited local/demo operation. Authentication, role permissions, reservations, invoices, accounting, and PDF routes require PostgreSQL.

```powershell
Copy-Item .env.example .env
# Edit DATABASE_URL with the PostgreSQL username and password configured on your machine.
npm run db:migrate
npm run db:seed
```

Create and restore a PostgreSQL backup. Restore requires an explicit confirmation because it replaces existing objects:

```powershell
npm run db:backup -- .\backups\rangyar.dump
$env:CONFIRM_RESTORE="true"
npm run db:restore -- .\backups\rangyar.dump
Remove-Item Env:CONFIRM_RESTORE
```

The migration creates products, warehouses, branches, locations, inventory, movements, orders, reservations, customers, drivers, vehicles, invoices, users, audit events, fiscal periods, chart of accounts, journal entries, and journal lines. The seed command imports the demo catalog and admin account idempotently.

## Run locally

```powershell
git clone https://github.com/<your-username>/rangyar-integrated-warehouse.git
cd rangyar-integrated-warehouse
npm start
```

Open [http://localhost:3000](http://localhost:3000) in a browser.

For development with automatic server restart:

```powershell
npm run dev
```

API smoke tests:

```powershell
$env:TEST_PORT=3000
npm run test:api
```

The API test suite covers authentication, role permissions, warehouse boundaries, the complete order/reservation workflow, concurrent full-stock reservations, accounting journal entries and ledger reads, invoice creation, delivery HTML, and invoice PDF generation. It creates and removes its test records. Run it with authentication enabled to exercise permission checks:

```powershell
$env:REQUIRE_AUTH="true"
npm run test:api
Remove-Item Env:REQUIRE_AUTH
```

Health check:

```text
GET /api/health
```

Containerized local stack:

```powershell
docker compose up --build
```

CI runs on pushes and pull requests through `.github/workflows/ci.yml`: it starts PostgreSQL, runs migrations and seed, starts the server, and executes the authenticated API suite. Before production, replace all demo secrets, use a managed secret store, enable HTTPS/reverse proxy, schedule and verify backups, monitor structured logs, and test restore procedures.

## Project structure

```text
.
├── public/
│   ├── app.js          # Frontend views, forms, API calls, and dashboard UI
│   ├── index.html      # RTL application shell
│   └── styles.css      # Responsive visual design
├── data.json           # Local demo data store, generated on first run
├── schema.sql           # PostgreSQL schema and idempotent migrations
├── scripts/             # Migration, seed, and API tests
├── package.json        # Run scripts and project metadata
├── server.js           # HTTP server, API routes, and persistence layer
└── README.md
```

## API endpoints currently available

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/bootstrap` | Load products, warehouses, locations, inventory, orders, accounting, and audit data |
| `GET` | `/api/health` | Report service and database health |
| `POST` | `/api/products` | Create a product |
| `POST` | `/api/movements` | Create an inventory movement |
| `POST` | `/api/orders` | Create a sales order |
| `PATCH` | `/api/orders/:id/status` | Advance an order through its allowed status flow |
| `POST` | `/api/orders/:id/reserve` | Reserve sellable inventory transactionally |
| `POST` | `/api/orders/:id/release-reservation` | Release an order reservation |
| `POST` | `/api/orders/:id/invoice` | Create a final invoice |
| `GET` | `/api/orders/:id/invoice` | Read the latest invoice for an order |
| `POST` | `/api/scan` | Find a product by barcode or SKU |
| `POST` | `/api/auth/login` | Authenticate a user and return a signed token |
| `GET` | `/api/auth/me` | Inspect the current authenticated user |
| `POST` | `/api/accounting/journal-entries` | Create a balanced, posted journal entry |
| `GET` | `/api/accounting/ledger?accountId=...` | Read posted ledger lines |
| `GET` | `/api/reports/inventory.csv` | Download inventory CSV compatible with Excel |
| `POST` | `/api/customers` | Create a customer master record |
| `POST` | `/api/drivers` | Create a driver master record |
| `POST` | `/api/vehicles` | Create a vehicle master record |
| `GET` | `/print/orders/:id/invoice` | Render a printable invoice HTML document |
| `GET` | `/print/orders/:id/delivery` | Render a printable delivery document |
| `GET` | `/print/orders/:id.pdf` | Generate an invoice PDF |

When `REQUIRE_AUTH=true`, send the returned token as `Authorization: Bearer <token>`. Roles are `admin`, `warehouse_manager`, `warehouse_operator`, `sales`, `accounting`, and `auditor`; non-admin users must be assigned rows in `user_warehouses` to access warehouse data. The initial development account is `admin` / `ChangeMe123!`; change it before any shared or production deployment.

Example barcode request:

```powershell
Invoke-RestMethod http://localhost:3000/api/scan `
  -Method Post `
  -ContentType 'application/json' `
  -Body '{"barcode":"6260001000012"}'
```

## Product and warehouse model

The current data model already separates the main operational concepts:

- Product and barcode
- Warehouse
- Storage location: hall, aisle, rack, and bin
- Inventory balance: quantity, reserved quantity, batch, and expiry
- Warehouse movement document
- Sales order and delivery information
- Accounting summary
- Audit event

All stock mutations should continue to happen through movement documents. Direct inventory editing should not be introduced in future versions.

## Product roadmap

### Phase 1 — Operational warehouse core

Goal: make inventory trustworthy and traceable across every warehouse.

- ✅ PostgreSQL persistence with JSON fallback for local/demo mode
- ✅ Database transactions and row-level stock locking for reservations
- ✅ User authentication and role-based permissions
- ✅ Warehouse-level access restrictions
- ✅ Add expiry rules, FEFO reservation selection, and sales returns; full batch rules, FIFO, and quarantine remain
- ✅ Add stock reservations; cycle-count approval workflows remain
- Add barcode label printing and USB/Bluetooth/mobile scanner support
- Add offline mobile capture with conflict-safe synchronization
- ✅ Add database migrations and idempotent seed data; backups and restore procedures remain

### Phase 2 — Sales, purchasing, and logistics

Goal: connect commercial documents to physical movement and delivery.

- ✅ Add sales orders, invoices, and sales-return movements; purchase orders, quotations, and credit notes remain
- Add customers, suppliers, drivers, vehicles, routes, and delivery addresses
- ✅ Add loading, dispatch, delivery status flow, printable delivery document, and proof-of-delivery capture; picking and packing remain
- Add shipment documents with full source, destination, customer, driver, vehicle, and timestamps
- Calculate ETA from route, loading time, and optional map-service integration
- Add document approvals between sales, warehouse, and finance
- ✅ Add invoice PDF and printable delivery documents; Excel and broader report exports remain

### Phase 3 — Integrated accounting

Goal: make every approved commercial and warehouse document financially consistent.

- ✅ Add chart of accounts, fiscal periods, journal entries, and general-ledger API foundation
- Receivables, payables, receipts, and payments remain
- Calculate inventory valuation and product cost using the selected costing method
- Calculate gross profit by product, customer, city, warehouse, and period
- Add tax configuration and local accounting requirements
- Add reconciliation between warehouse stock, inventory valuation, and accounting ledger
- Add an integration adapter for the company’s accounting system or expose a stable API

### Phase 4 — Analytics and optimization

Goal: turn operational history into purchasing, stocking, and commercial decisions.

- Add sales and demand trends by product, month, city, and customer
- Detect fast-moving, slow-moving, dormant, and near-expiry products
- Calculate reorder point, safety stock, and purchase recommendations
- Add demand forecasting with confidence indicators
- Optimize storage placement based on capacity, movement frequency, and product constraints
- Track warehouse productivity, picking time, delivery performance, and driver KPIs
- Add scheduled reports and management alerts

### Phase 5 — Production readiness

Goal: operate securely and reliably across the company.

- Containerized deployment with separate web, API, database, and worker services
- HTTPS, secret management, rate limits, structured logging, and monitoring
- Automated tests and CI/CD pipeline
- Database backup verification and disaster-recovery drills
- Audit-log retention and tamper-evident storage
- Load testing for concurrent warehouses, scanners, and reporting users
- User training, operational runbooks, and staged rollout per warehouse

## Security and audit requirements

The production version must include:

- Role-based access for administrators, warehouse staff, sales, purchasing, finance, drivers, auditors, and managers
- Multi-step approval for stock adjustments, document cancellation, pricing, and payments
- Immutable business-document history using reversal or correction documents instead of deletion
- User, device, timestamp, before-value, and after-value audit details
- Two-factor authentication for sensitive roles
- Encryption in transit and secure handling of personal, financial, and driver information
- Warehouse and branch data isolation
- Backup, restore, and retention policies

## Testing strategy

The implementation should progressively cover:

- Unit tests for stock calculations, reservations, costing, reorder points, and ETA logic
- Integration tests for movement transactions and concurrent stock updates
- API tests for products, scans, orders, movements, and approvals
- End-to-end tests for receive, put-away, pick, transfer, dispatch, delivery, return, and reconciliation flows
- Permission tests for every role and warehouse boundary
- Regression tests for barcode duplicates, expired items, quarantined items, negative stock, and failed synchronization
- Performance tests for large inventories and concurrent scanner activity

## Contribution workflow

1. Create a feature branch from `main`.
2. Keep business operations in API/service code and UI concerns in `public/`.
3. Do not edit inventory balances directly; add a movement or correction document.
4. Add or update tests for every business-rule change.
5. Use clear conventional commit messages.
6. Open a pull request with screenshots for UI changes and a short verification checklist.

## Initial commit and push

After creating the GitHub repository, use:

```powershell
git init
git add README.md package.json server.js public data.json
git commit -m "feat: bootstrap integrated warehouse operations MVP"
git branch -M main
git remote add origin https://github.com/<your-username>/rangyar-integrated-warehouse.git
git push -u origin main
```

If this folder already has the correct Git history, do not run `git init`; use only `git add`, `git commit`, `git branch`, `git remote`, and `git push` as needed.

## License

Choose a license before making the repository public. For a private company product, keep the repository private unless the company explicitly approves an open-source license.

---

# رنگ‌یار — سامانه یکپارچه انبار و عملیات

رنگ‌یار یک سامانه وب فارسی و راست‌به‌چپ برای مدیریت موجودی چند انبار، عملیات بارکد، فروش، حمل، شاخص‌های حسابداری و تاریخچه حسابرسی یک شرکت بزرگ تولیدکننده رنگ است.

> وضعیت فعلی: **MVP قابل اجرا با گردش PostgreSQL**. احراز هویت، کنترل دسترسی انبار، رزرو تراکنشی، حسابداری، فاکتور و اسناد PDF پیاده‌سازی شده‌اند. برای production هنوز سخت‌سازی عملیاتی، پایش، پشتیبان‌گیری و اتصال‌های بیرونی لازم است.

## نام پیشنهادی ریپازیتوری

نام پیشنهادی:

```text
rangyar-integrated-warehouse
```

گزینه‌های جایگزین:

- `paint-warehouse-management`
- `rangyar-erp`
- `multi-warehouse-operations`

## قابلیت‌های فعلی MVP

- داشبورد مدیریتی فارسی و راست‌به‌چپ
- کاتالوگ محصول با کد کالا، بارکد، گروه، واحد، قیمت و نقطه سفارش
- چند انبار و مکان سلسله‌مراتبی برای نگهداری کالا
- مشاهده موجودی لحظه‌ای، موجودی رزروشده و موجودی قابل فروش
- ثبت اسناد ورود خرید، خروج فروش، مرجوعی فروش و انتقال بین انبارها
- جلوگیری از خروج بیشتر از موجودی قابل فروش
- API جست‌وجوی بارکد با پشتیبانی از بارکد و SKU
- ثبت سفارش فروش با مشتری، مقصد، راننده و زمان تقریبی تحویل
- داشبورد پایه حسابداری شامل درآمد، سود ناخالص، دریافتنی و پرداختنی
- گزارش وضعیت انبار، هشدار نقطه سفارش و شاخص‌های تحویل
- دفتر رویدادهای حسابرسی برای عملیات مهم
- ذخیره‌سازی PostgreSQL و fallback به JSON در صورت تنظیم‌نشدن `DATABASE_URL`
- احراز هویت نقش‌محور و فیلتر داده بر اساس دسترسی انبار
- گردش وضعیت سفارش، رزرو تراکنشی، فاکتور، بارنامه و تولید PDF
- زیرساخت سند حسابداری دوطرفه و دفتر کل

## فناوری‌های استفاده‌شده

- Node.js نسخه ۱۸ یا بالاتر
- سرور HTTP داخلی Node.js
- رابط کاربری JavaScript خام
- HTML و CSS با طراحی واکنش‌گرا و راست‌به‌چپ
- PostgreSQL با استفاده از `pg` برای مسیر اصلی داده
- `dotenv` برای تنظیمات محلی و `pdfkit` برای PDF فاکتور
- ذخیره‌سازی `data.json` فقط در حالت fallback محلی/نمایشی

## زیرساخت دیتابیس

اگر `DATABASE_URL` تنظیم شده باشد، سرور از PostgreSQL استفاده می‌کند؛ در غیر این صورت برای توسعه محدود به `data.json` برمی‌گردد. احراز هویت، نقش‌ها، رزرو، فاکتور، حسابداری و PDF به PostgreSQL نیاز دارند.

```powershell
Copy-Item .env.example .env
# مقدار DATABASE_URL را با نام کاربری و رمز PostgreSQL سیستم خودتان تنظیم کنید.
npm run db:migrate
npm run db:seed
```

برای پشتیبان‌گیری و بازیابی PostgreSQL:

```powershell
npm run db:backup -- .\backups\rangyar.dump
$env:CONFIRM_RESTORE="true"
npm run db:restore -- .\backups\rangyar.dump
Remove-Item Env:CONFIRM_RESTORE
```

migration جدول‌های محصولات، انبارها، شعب، مکان‌ها، موجودی، گردش‌ها، سفارش‌ها، رزروها، مشتریان، رانندگان، خودروها، فاکتورها، کاربران، حسابرسی، دوره‌های مالی، سرفصل‌ها و اسناد حسابداری را می‌سازد. seed داده‌های نمونه و کاربر مدیر را به‌صورت قابل تکرار وارد می‌کند.

## احراز هویت و نقش‌ها

برای فعال‌کردن ورود اجباری:

```env
REQUIRE_AUTH=true
AUTH_SECRET=یک-کلید-طولانی-و-تصادفی
RATE_LIMIT_PER_MINUTE=120
```

نقش‌های پایه شامل مدیر سیستم، مدیر انبار، انباردار، فروش، حسابداری و حسابرس هستند. حساب توسعه اولیه `admin` با رمز `ChangeMe123!` است و باید قبل از استفاده مشترک یا production تغییر کند.

## اجرای محلی

```powershell
git clone https://github.com/<your-username>/rangyar-integrated-warehouse.git
cd rangyar-integrated-warehouse
npm start
```

بعد از اجرا آدرس [http://localhost:3000](http://localhost:3000) را باز کنید.

برای توسعه با راه‌اندازی خودکار مجدد سرور:

```powershell
npm run dev
```

تست سریع API:

```powershell
$env:TEST_PORT=3000
npm run test:api
```

مجموعه تست API احراز هویت، نقش‌ها، مرز دسترسی انبار، چرخه کامل سفارش و رزرو، رزرو همزمان کل موجودی، سند حسابداری و دفتر کل، فاکتور، بارنامه HTML و PDF را پوشش می‌دهد و داده‌های آزمایشی خود را پاک می‌کند. برای اجرای تست‌های دسترسی:

```powershell
$env:REQUIRE_AUTH="true"
npm run test:api
Remove-Item Env:REQUIRE_AUTH
```

بررسی سلامت سرویس از مسیر زیر انجام می‌شود:

```text
GET /api/health
```

اجرای محیط Docker:

```powershell
docker compose up --build
```

CI/CD در فایل `.github/workflows/ci.yml` روی push و pull request اجرا می‌شود، PostgreSQL را بالا می‌آورد، migration و seed را اجرا می‌کند و تست کامل API احراز‌شده را انجام می‌دهد. قبل از production رمزهای نمونه را تعویض کنید، secret store و HTTPS داشته باشید، پشتیبان‌گیری زمان‌بندی‌شده و آزمون بازیابی را فعال کنید و لاگ‌های ساختاریافته را پایش کنید.

## ساختار پروژه

```text
.
├── public/
│   ├── app.js          # نماها، فرم‌ها، فراخوانی API و داشبورد
│   ├── index.html      # پوسته اصلی راست‌به‌چپ
│   └── styles.css      # طراحی واکنش‌گرا
├── data.json           # داده نمونه که در اولین اجرا ساخته می‌شود
├── schema.sql           # اسکیما و migrationهای PostgreSQL
├── scripts/             # migration، seed و تست‌های API
├── package.json        # اسکریپت‌ها و مشخصات پروژه
├── server.js           # سرور، مسیرهای API و لایه ذخیره‌سازی
└── README.md
```

## APIهای فعلی

| متد | مسیر | کاربرد |
|---|---|---|
| `GET` | `/api/bootstrap` | دریافت محصولات، انبارها، مکان‌ها، موجودی، سفارش‌ها، حسابداری و حسابرسی |
| `GET` | `/api/health` | بررسی سلامت سرویس و پایگاه‌داده |
| `POST` | `/api/products` | ایجاد محصول |
| `POST` | `/api/movements` | ایجاد سند گردش انبار |
| `POST` | `/api/orders` | ایجاد سفارش فروش |
| `PATCH` | `/api/orders/:id/status` | تغییر وضعیت سفارش طبق گردش مجاز |
| `POST` | `/api/orders/:id/reserve` | رزرو تراکنشی موجودی قابل فروش |
| `POST` | `/api/orders/:id/release-reservation` | آزادسازی رزرو سفارش |
| `POST` | `/api/orders/:id/invoice` | صدور فاکتور نهایی |
| `GET` | `/api/orders/:id/invoice` | دریافت آخرین فاکتور سفارش |
| `POST` | `/api/scan` | جست‌وجوی محصول با بارکد یا SKU |
| `POST` | `/api/auth/login` | ورود و دریافت توکن امضاشده |
| `GET` | `/api/auth/me` | مشاهده کاربر احراز‌شده |
| `POST` | `/api/accounting/journal-entries` | ثبت سند حسابداری متوازن و قطعی |
| `GET` | `/api/accounting/ledger?accountId=...` | دریافت ردیف‌های دفتر کل |
| `POST` | `/api/customers` | ثبت مشتری |
| `POST` | `/api/drivers` | ثبت راننده |
| `POST` | `/api/vehicles` | ثبت خودرو |
| `GET` | `/print/orders/:id/invoice` | نمایش HTML چاپی فاکتور |
| `GET` | `/print/orders/:id/delivery` | نمایش HTML چاپی بارنامه |
| `GET` | `/print/orders/:id.pdf` | تولید PDF فاکتور |
| `GET` | `/api/reports/inventory.csv` | دریافت خروجی موجودی سازگار با Excel |

در حالت `REQUIRE_AUTH=true` توکن باید در هدر `Authorization: Bearer <token>` ارسال شود. نقش‌ها شامل `admin`، `warehouse_manager`، `warehouse_operator`، `sales`، `accounting` و `auditor` هستند. کاربران غیرمدیر برای دسترسی به داده‌های انبار باید در جدول `user_warehouses` تخصیص داشته باشند. حساب توسعه `admin` با رمز `ChangeMe123!` است و قبل از استفاده مشترک یا production باید تغییر کند.

نمونه درخواست اسکن بارکد:

```powershell
Invoke-RestMethod http://localhost:3000/api/scan `
  -Method Post `
  -ContentType 'application/json' `
  -Body '{"barcode":"6260001000012"}'
```

## مدل محصول و انبار

مدل داده فعلی مفاهیم اصلی عملیاتی را جدا کرده است:

- محصول و بارکد
- انبار
- مکان نگهداری شامل سالن، راهرو، قفسه و خانه
- موجودی شامل تعداد، رزرو، بچ و تاریخ انقضا
- سند گردش انبار
- سفارش فروش و اطلاعات تحویل
- خلاصه حسابداری
- رویداد حسابرسی

تمام تغییرات موجودی باید از طریق اسناد گردش انجام شود. در نسخه‌های بعدی نیز نباید امکان ویرایش مستقیم موجودی اضافه شود.

## نقشه راه رشد پروژه

### فاز اول — هسته عملیاتی انبار

هدف: موجودی در تمام انبارها قابل اعتماد و قابل رهگیری باشد.

- ✅ استفاده از PostgreSQL با fallback به JSON برای توسعه/نمایش
- ✅ تراکنش پایگاه‌داده و قفل‌گذاری ردیف‌های موجودی برای رزرو
- ✅ احراز هویت و نقش‌های دسترسی
- ✅ محدودسازی دسترسی کاربران به انبارهای مربوطه
- ✅ پشتیبانی از تاریخ انقضا، FEFO در رزرو و مرجوعی فروش؛ قوانین کامل بچ، FIFO و قرنطینه باقی مانده است
- ✅ رزرو موجودی؛ شمارش دوره‌ای با گردش تأیید باقی مانده است
- چاپ لیبل و پشتیبانی از بارکدخوان USB، بلوتوث و موبایل
- ثبت آفلاین موبایل و همگام‌سازی ایمن
- ✅ migration و seed قابل تکرار؛ پشتیبان‌گیری و بازیابی باقی مانده است

### فاز دوم — فروش، خرید و لجستیک

هدف: اتصال اسناد تجاری به گردش فیزیکی کالا و تحویل.

- ✅ سفارش فروش، فاکتور و سند مرجوعی فروش؛ خرید، پیش‌فاکتور و اصلاحیه باقی مانده است
- مشتری، تأمین‌کننده، راننده، خودرو، مسیر و نشانی تحویل
- ✅ بارگیری، ارسال، تحویل، سند چاپی حمل و ثبت اثبات تحویل؛ برداشت و بسته‌بندی باقی مانده است
- بارنامه با اطلاعات کامل مبدأ، مقصد، مشتری، راننده، خودرو و زمان‌ها
- محاسبه ETA با زمان بارگیری و سرویس نقشه اختیاری
- تأیید جداگانه فروش، انبار و مالی
- ✅ PDF فاکتور و سند چاپی حمل؛ خروجی Excel و گزارش‌های گسترده‌تر باقی مانده است

### فاز سوم — حسابداری یکپارچه

هدف: هر سند تجاری و انبار تأییدشده با حسابداری سازگار باشد.

- ✅ کدینگ حساب‌ها، دوره مالی، اسناد روزنامه و زیرساخت API دفتر کل
- دریافتنی، پرداختنی، دریافت و پرداخت باقی مانده است
- ارزش‌گذاری موجودی و بهای تمام‌شده بر اساس روش انتخابی
- محاسبه سود هر محصول، مشتری، شهر، انبار و دوره
- تنظیمات مالیات و الزامات حسابداری محلی
- تطبیق موجودی انبار، ارزش موجودی و دفتر مالی
- اتصال به نرم‌افزار حسابداری شرکت یا ارائه API پایدار

### فاز چهارم — تحلیل و بهینه‌سازی

هدف: تبدیل داده‌های عملیاتی به تصمیم خرید، جانمایی و فروش.

- تحلیل فروش و تقاضا بر اساس محصول، ماه، شهر و مشتری
- تشخیص کالاهای پرفروش، کم‌گردش، بدون گردش و نزدیک به انقضا
- محاسبه نقطه سفارش، موجودی اطمینان و پیشنهاد خرید
- پیش‌بینی تقاضا با نمایش میزان اطمینان
- پیشنهاد جانمایی بر اساس ظرفیت، گردش و محدودیت محصول
- سنجش بهره‌وری انبار، زمان برداشت، عملکرد تحویل و رانندگان
- گزارش‌های زمان‌بندی‌شده و هشدارهای مدیریتی

### فاز پنجم — آماده‌سازی برای تولید

هدف: بهره‌برداری امن و پایدار در همه شعب و انبارها.

- استقرار کانتینری با سرویس‌های جداگانه وب، API، پایگاه‌داده و worker
- HTTPS، مدیریت secret، محدودیت نرخ، لاگ ساختاریافته و مانیتورینگ
- تست خودکار و CI/CD
- بررسی دوره‌ای صحت backup و تمرین بازیابی بحران
- نگهداری ضد‌دستکاری لاگ حسابرسی
- تست بار برای کاربران، بارکدخوان‌ها و گزارش‌های هم‌زمان
- آموزش کاربران، مستند عملیات و راه‌اندازی مرحله‌ای هر انبار

## الزامات امنیت و حسابرسی

نسخه production باید شامل این موارد باشد:

- نقش‌های جدا برای مدیر، انباردار، فروش، خرید، مالی، راننده، حسابرس و مدیر سیستم
- تأیید چندمرحله‌ای برای اصلاح موجودی، ابطال سند، قیمت‌گذاری و پرداخت
- عدم حذف تاریخچه اسناد و استفاده از سند برگشت یا اصلاحیه
- ثبت کاربر، دستگاه، زمان، مقدار قبل و بعد
- احراز هویت دومرحله‌ای برای نقش‌های حساس
- رمزنگاری ارتباطات و محافظت از اطلاعات شخصی، مالی و رانندگان
- جداسازی داده‌های شعب و انبارها
- سیاست پشتیبان‌گیری، بازیابی و نگهداری اطلاعات

## استراتژی تست

تست‌های پروژه باید به‌تدریج این موارد را پوشش دهند:

- تست منطق موجودی، رزرو، بهای تمام‌شده، نقطه سفارش و ETA
- تست تراکنش اسناد و به‌روزرسانی هم‌زمان موجودی
- تست API محصول، اسکن، سفارش، گردش و تأییدها
- تست کامل دریافت، جانمایی، برداشت، انتقال، ارسال، تحویل، برگشت و تطبیق
- تست سطح دسترسی نقش‌ها و مرز انبارها
- تست بارکد تکراری، کالای منقضی، قرنطینه، موجودی منفی و همگام‌سازی ناموفق
- تست کارایی در موجودی بزرگ و فعالیت هم‌زمان چند بارکدخوان

## روند مشارکت در پروژه

1. از شاخه `main` یک feature branch بسازید.
2. منطق عملیات را در API و مسائل ظاهری را در `public/` نگه دارید.
3. موجودی را مستقیم ویرایش نکنید؛ سند گردش یا اصلاحیه ثبت کنید.
4. برای هر تغییر قانون کسب‌وکار تست اضافه یا اصلاح کنید.
5. از پیام‌های commit واضح و ترجیحاً Conventional Commit استفاده کنید.
6. برای تغییرات UI تصویر و برای تغییرات عملیاتی چک‌لیست تست در Pull Request قرار دهید.

## commit و push مرحله اول

بعد از ساخت ریپازیتوری در GitHub این دستورات را اجرا کنید:

```powershell
git init
git add README.md package.json server.js public data.json
git commit -m "feat: bootstrap integrated warehouse operations MVP"
git branch -M main
git remote add origin https://github.com/<your-username>/rangyar-integrated-warehouse.git
git push -u origin main
```

اگر این پوشه از قبل تاریخچه Git درست دارد، `git init` را دوباره اجرا نکنید و فقط دستورات add، commit، branch، remote و push موردنیاز را اجرا کنید.

## مجوز استفاده

قبل از عمومی کردن ریپازیتوری، مجوز استفاده را مشخص کنید. برای یک محصول داخلی شرکتی، بهتر است ریپازیتوری خصوصی بماند مگر اینکه شرکت رسماً با انتشار متن‌باز موافقت کرده باشد.
