require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const postgres = require('./db');
const auth = require('./auth');

const PORT = process.env.PORT || 3000;
const RATE_LIMIT_PER_MINUTE = Number(process.env.RATE_LIMIT_PER_MINUTE || 120);
const rateBuckets = new Map();
const dataFile = path.join(__dirname, 'data.json');
const publicDir = path.join(__dirname, 'public');

function structuredLog(event, fields={}) { process.stdout.write(`${JSON.stringify({time:new Date().toISOString(),event,...fields})}\n`); }
function clientAddress(req) { return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim(); }
function allowedByRateLimit(req) { const now=Date.now(), key=clientAddress(req), bucket=rateBuckets.get(key); if(!bucket || now-bucket.startedAt>=60000){rateBuckets.set(key,{startedAt:now,count:1});return true} if(bucket.count>=RATE_LIMIT_PER_MINUTE)return false; bucket.count++; return true; }
setInterval(()=>{const cutoff=Date.now()-60000;for(const [key,bucket] of rateBuckets)if(bucket.startedAt<cutoff)rateBuckets.delete(key)},60000).unref();

const initial = {
  products: [
    { id:'p1', sku:'CLR-001', barcode:'6260001000012', name:'رنگ اکریلیک سفید', category:'رنگ ساختمانی', unit:'سطل', price:1850000, reorderPoint:30, safetyStock:15 },
    { id:'p2', sku:'CLR-002', barcode:'6260001000029', name:'رنگ روغنی طوسی', category:'رنگ ساختمانی', unit:'سطل', price:2450000, reorderPoint:20, safetyStock:10 },
    { id:'p3', sku:'CLR-003', barcode:'6260001000036', name:'ضدزنگ قرمز', category:'پوشش صنعتی', unit:'قوطی', price:890000, reorderPoint:40, safetyStock:20 }
  ],
  warehouses: [
    { id:'w1', name:'انبار مرکزی تهران', city:'تهران', capacity:1200 },
    { id:'w2', name:'انبار شعبه اصفهان', city:'اصفهان', capacity:600 },
    { id:'w3', name:'انبار کارخانه', city:'قزوین', capacity:900 }
  ],
  locations: [
    { id:'l1', warehouseId:'w1', code:'A-01-01-01', hall:'سالن A', aisle:'01', rack:'01', bin:'01', capacity:100, occupied:76, status:'فعال' },
    { id:'l2', warehouseId:'w1', code:'A-01-01-02', hall:'سالن A', aisle:'01', rack:'01', bin:'02', capacity:100, occupied:42, status:'فعال' },
    { id:'l3', warehouseId:'w2', code:'B-02-03-01', hall:'سالن B', aisle:'02', rack:'03', bin:'01', capacity:80, occupied:18, status:'فعال' },
    { id:'l4', warehouseId:'w3', code:'Q-01-01-01', hall:'قرنطینه', aisle:'01', rack:'01', bin:'01', capacity:50, occupied:7, status:'قرنطینه' }
  ],
  inventory: [
    { id:'i1', productId:'p1', warehouseId:'w1', locationId:'l1', quantity:76, reserved:18, batch:'B-1405-08', expiry:'2027-08-22' },
    { id:'i2', productId:'p2', warehouseId:'w1', locationId:'l2', quantity:42, reserved:8, batch:'B-1405-07', expiry:'2027-07-13' },
    { id:'i3', productId:'p1', warehouseId:'w2', locationId:'l3', quantity:18, reserved:0, batch:'B-1405-08', expiry:'2027-08-22' },
    { id:'i4', productId:'p3', warehouseId:'w3', locationId:'l4', quantity:7, reserved:0, batch:'B-1405-06', expiry:'2027-06-10' }
  ],
  movements: [
    { id:'m1', number:'WH-1405-0001', type:'ورود خرید', productId:'p1', quantity:76, warehouseId:'w1', user:'علی رضایی', createdAt:'2026-11-09T08:35:00+03:30', status:'نهایی' },
    { id:'m2', number:'WH-1405-0002', type:'خروج فروش', productId:'p2', quantity:12, warehouseId:'w1', user:'سارا احمدی', createdAt:'2026-11-09T08:12:00+03:30', status:'تأییدشده' },
    { id:'m3', number:'WH-1405-0003', type:'انتقال بین انبار', productId:'p1', quantity:20, warehouseId:'w2', user:'محمد کریمی', createdAt:'2026-11-08T16:20:00+03:30', status:'در حال پردازش' }
  ],
  orders: [
    { id:'o1', number:'SO-1405-0148', customer:'شرکت سازه نوین', destination:'مشهد', product:'رنگ اکریلیک سفید', quantity:24, driver:'حسین مرادی', status:'در حال آماده‌سازی', eta:'۱ روز و ۶ ساعت' },
    { id:'o2', number:'SO-1405-0147', customer:'فروشگاه رنگ‌آرا', destination:'کرج', product:'رنگ روغنی طوسی', quantity:8, driver:'رضا اکبری', status:'ارسال‌شده', eta:'۲ ساعت' },
    { id:'o3', number:'SO-1405-0146', customer:'پروژه برج آفتاب', destination:'تهران', product:'ضدزنگ قرمز', quantity:15, driver:'—', status:'ثبت‌شده', eta:'—' }
  ],
  audit: [
    { id:'a1', action:'ثبت رسید خرید', entity:'WH-1405-0001', user:'علی رضایی', time:'امروز، ۰۸:۳۵', detail:'۷۶ سطل رنگ اکریلیک سفید' },
    { id:'a2', action:'تأیید خروج فروش', entity:'WH-1405-0002', user:'سارا احمدی', time:'امروز، ۰۸:۱۲', detail:'۱۲ سطل رنگ روغنی طوسی' },
    { id:'a3', action:'ورود کاربر', entity:'سیستم', user:'مدیر سیستم', time:'امروز، ۰۷:۵۸', detail:'ورود موفق با احراز هویت دومرحله‌ای' }
  ],
  accounting: { receivable: 485000000, payable: 172000000, revenue: 1280000000, grossProfit: 318000000 }
};

function load() { if (!fs.existsSync(dataFile)) fs.writeFileSync(dataFile, JSON.stringify(initial, null, 2)); return JSON.parse(fs.readFileSync(dataFile, 'utf8')); }
function save(db) { fs.writeFileSync(dataFile, JSON.stringify(db, null, 2)); }
function json(res, code, body) { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store'}); res.end(JSON.stringify(body)); }
function html(res, code, content) { res.writeHead(code, {'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store'}); res.end(content); }
function escapeHtml(value='') { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c])); }
function body(req) { return new Promise((resolve,reject)=>{ let s=''; req.on('data',c=>s+=c); req.on('end',()=>{try{resolve(s?JSON.parse(s):{})}catch(e){reject(e)}}) }); }
function id(prefix) { return prefix + crypto.randomBytes(4).toString('hex'); }
function productName(db,id) { return db.products.find(p=>p.id===id)?.name || 'نامشخص'; }
function requiredValue(value, label) { if (value === undefined || value === null || String(value).trim() === '') throw new Error(`${label} الزامی است`); return String(value).trim(); }
function positiveQuantity(value) { const n=Number(value); if (!Number.isInteger(n) || n <= 0) throw new Error('تعداد باید عدد صحیح مثبت باشد'); return n; }

async function api(req,res) {
  const db=postgres.enabled ? null : load(), url=new URL(req.url, `http://${req.headers.host}`), p=url.pathname;
  const user=auth.current(req);
  if (req.method==='GET' && p==='/api/health') { let database='json-fallback'; if(postgres.enabled){try{await postgres.query('SELECT 1'); database='postgresql'}catch{database='database-error'}} return json(res,database==='database-error'?503:200,{status:database==='database-error'?'degraded':'ok',database,time:new Date().toISOString()}); }
  if (req.method==='POST' && p==='/api/auth/login') { const x=await body(req); if(!postgres.enabled) return json(res,503,{error:'احراز هویت نیازمند PostgreSQL است'}); const user=await auth.login(x.username,x.password); return user ? json(res,200,user) : json(res,401,{error:'نام کاربری یا رمز عبور نادرست است'}); }
  if (req.method==='GET' && p==='/api/auth/me') return json(res,200,{authenticated:Boolean(auth.current(req)), user:auth.current(req)});
  if (postgres.enabled && req.method==='GET' && p.startsWith('/print/orders/') && p.endsWith('.pdf')) { const orderId=p.split('/')[3].replace(/\.pdf$/,''); const snap=await postgres.snapshot(); const order=snap.orders.find(x=>x.id===orderId); const inv=await postgres.invoice(orderId); if(!order||!inv) return json(res,404,{error:'سند یافت نشد'}); return pdfInvoice(res,order,inv); }
  if (postgres.enabled && req.method==='POST' && ['/api/customers','/api/drivers','/api/vehicles'].includes(p)) { const user=auth.current(req); if (auth.authRequired() && !auth.assertRole(user,['admin','sales','warehouse_manager'])) return json(res,403,{error:'دسترسی ثبت اطلاعات پایه ندارید'}); const x=await body(req); const type=p.split('/').pop().slice(0,-1); return json(res,201,await postgres.createMaster(type,x)); }
  if (postgres.enabled && req.method==='PATCH' && p.startsWith('/api/orders/') && p.endsWith('/status')) { if(auth.authRequired() && !auth.assertRole(user,['admin','sales','warehouse_manager'])) return json(res,user?403:401,{error:user?'دسترسی تغییر وضعیت سفارش ندارید':'ورود به سامانه الزامی است'}); const x=await body(req); const orderId=p.split('/')[3]; if(!['ثبت‌شده','تأییدشده','در حال آماده‌سازی','در حال برداشت','بسته‌بندی‌شده','بارگیری‌شده','ارسال‌شده','تحویل‌شده','برگشتی'].includes(x.status)) return json(res,400,{error:'وضعیت سفارش معتبر نیست'}); return json(res,200,await postgres.updateOrderStatus(orderId,x.status)); }
  if (postgres.enabled && req.method==='POST' && p.startsWith('/api/orders/') && p.endsWith('/proof-of-delivery')) { if(auth.authRequired() && !auth.assertRole(user,['admin','sales','warehouse_manager'])) return json(res,user?403:401,{error:user?'دسترسی ثبت اثبات تحویل ندارید':'ورود به سامانه الزامی است'}); return json(res,201,await postgres.createDeliveryProof(p.split('/')[3],await body(req),user)); }
  if (postgres.enabled && req.method==='POST' && p.startsWith('/api/orders/') && p.endsWith('/reserve')) { if(auth.authRequired() && !auth.assertRole(user,['admin','sales','warehouse_manager'])) return json(res,403,{error:'دسترسی رزرو سفارش ندارید'}); const orderId=p.split('/')[3]; return json(res,200,await postgres.reserveOrder(orderId,user)); }
  if (postgres.enabled && req.method==='POST' && p.startsWith('/api/orders/') && p.endsWith('/release-reservation')) { if(auth.authRequired() && !auth.assertRole(user,['admin','sales','warehouse_manager'])) return json(res,403,{error:'دسترسی آزادسازی رزرو ندارید'}); const orderId=p.split('/')[3]; return json(res,200,await postgres.releaseOrder(orderId,user)); }
  if (postgres.enabled && req.method==='POST' && p.startsWith('/api/orders/') && p.endsWith('/invoice')) { if(auth.authRequired() && !auth.assertRole(user,['admin','sales','accounting'])) return json(res,user?403:401,{error:user?'دسترسی صدور فاکتور ندارید':'ورود به سامانه الزامی است'}); const x=await body(req); return json(res,201,await postgres.createInvoice(p.split('/')[3],x)); }
  if (postgres.enabled && req.method==='GET' && p.startsWith('/api/orders/') && p.endsWith('/invoice')) { if(auth.authRequired() && !auth.assertRole(user,['admin','sales','accounting','auditor'])) return json(res,user?403:401,{error:user?'دسترسی مشاهده فاکتور ندارید':'ورود به سامانه الزامی است'}); const inv=await postgres.invoice(p.split('/')[3]); return inv?json(res,200,inv):json(res,404,{error:'فاکتور یافت نشد'}); }
  if (postgres.enabled && req.method==='GET' && p.startsWith('/print/orders/') && p.endsWith('/invoice')) { const orderId=p.split('/')[3]; const snap=await postgres.snapshot(); const order=snap.orders.find(x=>x.id===orderId), inv=await postgres.invoice(orderId); if(!order||!inv) return html(res,404,'<h1>سند یافت نشد</h1>'); return html(res,200,printDocument('فاکتور فروش',inv.number,`<div class="cols"><div><b>مشتری:</b> ${escapeHtml(order.customer)}</div><div><b>مقصد:</b> ${escapeHtml(order.destination)}</div><div><b>شماره سفارش:</b> ${escapeHtml(order.number)}</div></div><table><tr><th>شرح کالا</th><th>تعداد</th><th>مبلغ پایه</th></tr><tr><td>${escapeHtml(order.product)}</td><td>${order.quantity}</td><td>${inv.subtotal.toLocaleString('fa-IR')} ریال</td></tr></table><div class="totals"><p>مبلغ پایه: ${inv.subtotal.toLocaleString('fa-IR')} ریال</p><p>تخفیف: ${inv.discount.toLocaleString('fa-IR')} ریال</p><p>مالیات: ${inv.tax.toLocaleString('fa-IR')} ریال</p><strong>مبلغ نهایی: ${inv.total.toLocaleString('fa-IR')} ریال</strong></div>`)); }
  if (postgres.enabled && req.method==='GET' && p.startsWith('/print/orders/') && p.endsWith('/delivery')) { const orderId=p.split('/')[3]; const snap=await postgres.snapshot(); const order=snap.orders.find(x=>x.id===orderId); if(!order) return html(res,404,'<h1>سفارش یافت نشد</h1>'); return html(res,200,printDocument('بارنامه و رسید حمل',order.number,`<div class="cols"><div><b>مشتری:</b> ${escapeHtml(order.customer)}</div><div><b>مبدأ:</b> ${escapeHtml(snap.warehouses.find(w=>w.id===order.sourceWarehouseId)?.name||'انبار مرکزی')}</div><div><b>مقصد:</b> ${escapeHtml(order.destination)}</div><div><b>راننده:</b> ${escapeHtml(order.driver||'—')}</div><div><b>خودرو:</b> ${escapeHtml(order.vehicleId||'—')}</div><div><b>وضعیت:</b> ${escapeHtml(order.status)}</div></div><table><tr><th>محصول</th><th>تعداد</th><th>زمان تقریبی تحویل</th></tr><tr><td>${escapeHtml(order.product)}</td><td>${order.quantity}</td><td>${escapeHtml(order.eta)}</td></tr></table><div class="signature"><span>امضای تحویل‌دهنده: __________________</span><span>امضای مشتری: __________________</span></div>`)); }
  if (req.method==='GET' && p==='/api/reports/inventory.csv') { const snap=postgres.enabled?await postgres.snapshot():db; const csv=inventoryCsv(snap); res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="inventory-report.csv"'}); return res.end(csv); }
  if (auth.authRequired() && !user) return json(res,401,{error:'ورود به سامانه الزامی است'});
  if (auth.authRequired() && req.method==='POST' && p==='/api/products' && !auth.assertRole(user,['admin','warehouse_manager'])) return json(res,403,{error:'دسترسی ثبت محصول ندارید'});
  if (auth.authRequired() && req.method==='POST' && p==='/api/movements' && !auth.assertRole(user,['admin','warehouse_manager','warehouse_operator'])) return json(res,403,{error:'دسترسی ثبت سند انبار ندارید'});
  if (auth.authRequired() && req.method==='POST' && p==='/api/orders' && !auth.assertRole(user,['admin','sales'])) return json(res,403,{error:'دسترسی ثبت سفارش ندارید'});
  if (postgres.enabled && req.method==='POST' && p==='/api/accounting/journal-entries') {
    if (!auth.assertRole(user,['admin','accounting'])) return json(res,403,{error:'دسترسی ثبت سند حسابداری ندارید'});
    const x=await body(req); try { return json(res,201,await postgres.createJournalEntry(x,user)); } catch (error) { return json(res,400,{error:error.message}); }
  }
  if (postgres.enabled && req.method==='GET' && p==='/api/accounting/ledger') {
    if (!auth.assertRole(user,['admin','accounting','auditor'])) return json(res,403,{error:'دسترسی مشاهده دفتر کل ندارید'});
    const accountId=url.searchParams.get('accountId'); if(!accountId) return json(res,400,{error:'accountId الزامی است'});
    return json(res,200,await postgres.ledger(accountId,url.searchParams.get('fiscalPeriodId')));
  }
  if (req.method==='GET' && p==='/api/bootstrap') {
    if (postgres.enabled && user && user.role !== 'admin') {
      const allowed = (await postgres.query('SELECT warehouse_id FROM user_warehouses WHERE user_id=$1',[user.sub])).rows.map(x=>x.warehouse_id);
      const snap = await postgres.snapshot();
      return json(res,200,{...snap, warehouses:snap.warehouses.filter(w=>allowed.includes(w.id)), locations:snap.locations.filter(l=>allowed.includes(l.warehouseId)), inventory:snap.inventory.filter(i=>allowed.includes(i.warehouseId)), movements:snap.movements.filter(m=>allowed.includes(m.warehouseId)), orders:snap.orders.filter(o=>!o.sourceWarehouseId||allowed.includes(o.sourceWarehouseId))});
    }
    return json(res,200,postgres.enabled ? await postgres.snapshot() : db);
  }
  if (req.method==='POST' && p==='/api/products') { const x=await body(req); if (postgres.enabled) return json(res,201,await postgres.createProduct(x)); const item={id:id('p'),...x,name:requiredValue(x.name,'نام محصول'),sku:requiredValue(x.sku,'کد کالا'),barcode:requiredValue(x.barcode,'بارکد'),price:Number(x.price||0),reorderPoint:Number(x.reorderPoint||0),safetyStock:Number(x.safetyStock||0)}; if (![item.price,item.reorderPoint,item.safetyStock].every(Number.isFinite)||item.price<0||item.reorderPoint<0||item.safetyStock<0) throw new Error('مقادیر عددی محصول معتبر نیستند'); db.products.push(item); save(db); return json(res,201,item); }
  if (req.method==='POST' && p==='/api/movements') { const x=await body(req); if (postgres.enabled) { if (user && !(await postgres.canAccessWarehouse(user,x.warehouseId))) return json(res,403,{error:'به این انبار دسترسی ندارید'}); return json(res,201,await postgres.createMovement(x,user)); } const qty=positiveQuantity(x.quantity); requiredValue(x.productId,'محصول'); requiredValue(x.warehouseId,'انبار'); requiredValue(x.locationId,'مکان'); if(!['ورود خرید','خروج فروش','مرجوعی فروش','انتقال بین انبار'].includes(x.type)) throw new Error('نوع گردش انبار معتبر نیست'); const inv=db.inventory.find(i=>i.productId===x.productId&&i.warehouseId===x.warehouseId&&i.locationId===x.locationId); if(!inv&&x.type!=='ورود خرید'&&x.type!=='مرجوعی فروش') return json(res,400,{error:'برای این مکان موجودی ثبت نشده است'}); if(inv && x.type==='خروج فروش' && inv.expiry && new Date(inv.expiry)<new Date(new Date().toISOString().slice(0,10))) return json(res,400,{error:'خروج کالای منقضی مجاز نیست'}); if(inv && x.type==='خروج فروش' && inv.quantity-inv.reserved<qty) return json(res,400,{error:'موجودی قابل فروش کافی نیست'}); if(inv) inv.quantity += x.type==='خروج فروش' ? -qty : qty; else db.inventory.push({id:id('i'),productId:x.productId,warehouseId:x.warehouseId,locationId:x.locationId,quantity:qty,reserved:0,batch:x.batch||'بدون بچ',expiry:x.expiry||''}); const m={id:id('m'),number:`WH-1405-${String(db.movements.length+1).padStart(4,'0')}`,...x,quantity:qty,user:user?.username||'system',createdAt:new Date().toISOString(),status:'پیش‌نویس'}; db.movements.unshift(m); db.audit.unshift({id:id('a'),action:'ثبت '+x.type,entity:m.number,user:user?.username||'system',time:'همین الان',detail:`${qty} واحد ${productName(db,x.productId)}`}); save(db); return json(res,201,m); }
  if (req.method==='POST' && p==='/api/orders') { const x=await body(req); if (postgres.enabled) { if (x.sourceWarehouseId && user && !(await postgres.canAccessWarehouse(user,x.sourceWarehouseId))) return json(res,403,{error:'به انبار مبدأ دسترسی ندارید'}); return json(res,201,await postgres.createOrder(x)); } const item={id:id('o'),number:`SO-1405-${String(db.orders.length+149).padStart(4,'0')}`,...x,customer:requiredValue(x.customer,'مشتری'),destination:requiredValue(x.destination,'مقصد'),product:requiredValue(x.product,'محصول'),quantity:positiveQuantity(x.quantity),status:'ثبت‌شده',eta:'در حال محاسبه'}; db.orders.unshift(item); save(db); return json(res,201,item); }
  if (req.method==='POST' && p==='/api/scan') { const x=await body(req); const product = postgres.enabled ? (await postgres.snapshot()).products.find(item=>item.barcode===x.barcode||item.sku===x.barcode) : db.products.find(item=>item.barcode===x.barcode||item.sku===x.barcode); return product ? json(res,200,{found:true,product}) : json(res,404,{found:false,error:'بارکد در سیستم یافت نشد'}); }
  return json(res,404,{error:'مسیر یافت نشد'});
}
function pdfInvoice(res, order, inv) { const doc=new PDFDocument({size:'A4',margin:50}); res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`inline; filename="${inv.number}.pdf"`}); doc.pipe(res); const font='C:/Windows/Fonts/arial.ttf'; try{doc.font(font)}catch{} doc.fontSize(22).text('RangYar - Invoice', {align:'right'}).moveDown(); doc.fontSize(12).text(`Invoice: ${inv.number}`, {align:'right'}).text(`Order: ${order.number}`, {align:'right'}).moveDown(); doc.fontSize(14).text('Customer: '+order.customer).text('Destination: '+order.destination).text('Product: '+order.product).text('Quantity: '+order.quantity).moveDown(); doc.fontSize(13).text('Subtotal: '+Number(inv.subtotal).toLocaleString()+' Rial').text('Discount: '+Number(inv.discount).toLocaleString()+' Rial').text('Tax: '+Number(inv.tax).toLocaleString()+' Rial').fontSize(16).text('Total: '+Number(inv.total).toLocaleString()+' Rial').moveDown(2); doc.fontSize(11).text('This document was generated by RangYar integrated warehouse system.',{align:'center'}); doc.end(); }
function csvCell(value) { return `"${String(value??'').replace(/"/g,'""')}"`; }
function inventoryCsv(snapshot) { const rows=[['محصول','کد کالا','انبار','مکان','تعداد','رزرو','قابل فروش','بچ','انقضا']]; for(const item of snapshot.inventory){const product=snapshot.products.find(x=>x.id===item.productId)||{},warehouse=snapshot.warehouses.find(x=>x.id===item.warehouseId)||{},location=snapshot.locations.find(x=>x.id===item.locationId)||{}; rows.push([product.name,product.sku,warehouse.name,location.code,item.quantity,item.reserved,item.quantity-item.reserved,item.batch,item.expiry]);} return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n'); }
function printDocument(title, number, body) { return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${title} ${number}</title><style>body{font-family:Tahoma,Arial,sans-serif;color:#172033;margin:40px;direction:rtl}header{display:flex;justify-content:space-between;border-bottom:3px solid #246bfd;padding-bottom:18px;margin-bottom:25px}h1{font-size:24px;margin:0}small{color:#667085}.cols{display:grid;grid-template-columns:1fr 1fr;gap:14px;background:#f5f7fb;padding:18px;border-radius:8px;margin-bottom:25px}table{width:100%;border-collapse:collapse;margin:20px 0}th,td{border:1px solid #dfe4ec;padding:12px;text-align:right}th{background:#edf3ff}.totals{width:360px;margin-right:auto;line-height:2}.totals strong{display:block;border-top:2px solid #172033;padding-top:8px;font-size:18px}.signature{display:flex;justify-content:space-between;margin-top:90px}@media print{body{margin:15mm}.no-print{display:none}}</style></head><body><header><div><h1>${title}</h1><small>رنگ‌یار | سامانه یکپارچه عملیات</small></div><div><b>${number}</b><br><small>${new Date().toLocaleDateString('fa-IR')}</small></div></header>${body}<button class="no-print" onclick="window.print()" style="margin-top:35px;padding:10px 20px">چاپ / ذخیره PDF</button></body></html>`; }

const server=http.createServer((req,res)=>{ const started=Date.now(); res.on('finish',()=>structuredLog('http_request',{method:req.method,path:req.url,status:res.statusCode,durationMs:Date.now()-started,ip:clientAddress(req)})); if(req.url.startsWith('/api/') || req.url.startsWith('/print/')) { if(!allowedByRateLimit(req)) return json(res,429,{error:'تعداد درخواست‌ها بیش از حد مجاز است'}); return api(req,res).catch(e=>json(res,/الزامی|باید|معتبر|کافی نیست|یافت نشد|مجاز نیست|منقضی/.test(e.message||'')?400:500,{error:e.message})); } let file=req.url==='/'?'/index.html':req.url; file=path.join(publicDir,path.normalize(file)); if(!file.startsWith(publicDir)) return json(res,403,{error:'forbidden'}); const ext=path.extname(file), types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.svg':'image/svg+xml'}; fs.readFile(file,(e,d)=>e?json(res,404,{error:'not found'}):(res.writeHead(200,{'Content-Type':types[ext]||'text/plain; charset=utf-8'}),res.end(d))); });
server.listen(PORT,()=>console.log(`Production Finder running at http://localhost:${PORT}`));
