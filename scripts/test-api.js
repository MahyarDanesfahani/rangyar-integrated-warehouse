require('dotenv').config();
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const base = `http://localhost:${process.env.TEST_PORT || process.env.PORT || 3000}`;
async function request(path, options) { const r=await fetch(base+path, options); const data=await r.json().catch(()=>({})); return {status:r.status,data}; }
async function requestRaw(path, options) { const r=await fetch(base+path, options); return {status:r.status,contentType:r.headers.get('content-type')||'',body:await r.arrayBuffer()}; }
function expectStatus(response, expected, step) { assert.equal(response.status, expected, `${step}: expected ${expected}, got ${response.status} (${JSON.stringify(response.data)})`); }
function testPassword() { const salt='api-test-salt'; return `${salt}:${crypto.scryptSync('ApiTest123!',salt,64).toString('hex')}`; }
async function createRoleTestUser() { const client=new Client({connectionString:process.env.DATABASE_URL}); await client.connect(); const username=`api_operator_${Date.now()}`; await client.query('INSERT INTO users(id,username,display_name,password_hash,role,active) VALUES($1,$2,$3,$4,$5,true)',[`test-${Date.now()}`,username,'API test operator',testPassword(),'warehouse_operator']); return {client,username}; }
async function cleanupOrder(orderId) { const client=new Client({connectionString:process.env.DATABASE_URL}); await client.connect(); await client.query('DELETE FROM invoices WHERE order_id=$1',[orderId]); await client.query('DELETE FROM orders WHERE id=$1',[orderId]); await client.end(); }
async function cleanupOrders(orderIds) { const client=new Client({connectionString:process.env.DATABASE_URL}); await client.connect(); await client.query('DELETE FROM invoices WHERE order_id=ANY($1::text[])',[orderIds]); await client.query('DELETE FROM orders WHERE id=ANY($1::text[])',[orderIds]); await client.end(); }
async function cleanupTestReservations(prefix) { const client=new Client({connectionString:process.env.DATABASE_URL}); await client.connect(); await client.query('BEGIN'); await client.query('UPDATE inventory i SET reserved=i.reserved-r.total FROM (SELECT r.inventory_id,SUM(r.quantity) total FROM order_reservations r JOIN orders o ON o.id=r.order_id WHERE o.customer LIKE $1 GROUP BY r.inventory_id) r WHERE i.id=r.inventory_id',[`${prefix}%`]); await client.query('DELETE FROM invoices WHERE order_id IN (SELECT id FROM orders WHERE customer LIKE $1)',[`${prefix}%`]); await client.query('DELETE FROM orders WHERE customer LIKE $1',[`${prefix}%`]); await client.query('COMMIT'); await client.end(); }
async function cleanupJournal(entryId) { const client=new Client({connectionString:process.env.DATABASE_URL}); await client.connect(); await client.query('DELETE FROM journal_entries WHERE id=$1',[entryId]); await client.end(); }
async function cleanupBatch(batch) { const client=new Client({connectionString:process.env.DATABASE_URL}); await client.connect(); await client.query('DELETE FROM movements WHERE batch=$1',[batch]); await client.query('DELETE FROM inventory WHERE batch=$1',[batch]); await client.end(); }
async function cleanupBatchesLike(prefix) { const client=new Client({connectionString:process.env.DATABASE_URL}); await client.connect(); await client.query('DELETE FROM movements WHERE batch LIKE $1',[`${prefix}%`]); await client.query('DELETE FROM inventory WHERE batch LIKE $1',[`${prefix}%`]); await client.end(); }
async function main(){
  const health=await request('/api/health'); assert.equal(health.status,200); assert.equal(health.data.status,'ok');
  const login=await request('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password:process.env.DEMO_ADMIN_PASSWORD||'ChangeMe123!'})}); assert.equal(login.status,200); assert.ok(login.data.token);
  const headers={authorization:`Bearer ${login.data.token}`}; const boot=await request('/api/bootstrap',{headers}); assert.equal(boot.status,200); assert.ok(boot.data.products.length>0);
  const me=await request('/api/auth/me',{headers}); assert.equal(me.status,200); assert.equal(me.data.authenticated,true); assert.equal(me.data.user.username,'admin');
  const unknown=await request('/api/scan',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({barcode:'not-a-real-barcode'})}); assert.equal(unknown.status,404);
  const inventoryReport=await requestRaw('/api/reports/inventory.csv',{headers}); assert.equal(inventoryReport.status,200); assert.match(inventoryReport.contentType,/text\/csv/); assert.ok(inventoryReport.body.byteLength>50);
  if (process.env.REQUIRE_AUTH === 'true' && health.data.database === 'postgresql') {
    const unauthStatus=await request('/api/orders/does-not-exist/status',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:'تحویل‌شده'})});
    assert.equal(unauthStatus.status,401);
    const unauthInvoice=await request('/api/orders/does-not-exist/invoice');
    assert.equal(unauthInvoice.status,401);
    const roleUser=await createRoleTestUser();
    try {
      const operatorLogin=await request('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:roleUser.username,password:'ApiTest123!'})});
      expectStatus(operatorLogin,200,'operator login');
      const denied=await request('/api/products',{method:'POST',headers:{authorization:`Bearer ${operatorLogin.data.token}`,'content-type':'application/json'},body:JSON.stringify({name:'Forbidden API test',sku:`FORB-${Date.now()}`,barcode:`FORB-${Date.now()}`})});
      expectStatus(denied,403,'operator product permission');
      const operatorHeaders={authorization:`Bearer ${operatorLogin.data.token}`};
      const restrictedBoot=await request('/api/bootstrap',{headers:operatorHeaders});
      expectStatus(restrictedBoot,200,'operator bootstrap');
      assert.equal(restrictedBoot.data.warehouses.length,0,'operator without assignment must not see warehouses');
      const stockForAccess=boot.data.inventory[0];
      const forbiddenMovement=await request('/api/movements',{method:'POST',headers:{...operatorHeaders,'content-type':'application/json'},body:JSON.stringify({type:'ورود خرید',productId:stockForAccess.productId,warehouseId:stockForAccess.warehouseId,locationId:stockForAccess.locationId,quantity:1})});
      expectStatus(forbiddenMovement,403,'operator warehouse boundary');
    } finally { await roleUser.client.query('DELETE FROM users WHERE username=$1',[roleUser.username]); await roleUser.client.end(); }
  }
  let workflow=null;
  if (health.data.database === 'postgresql') {
    await cleanupTestReservations('API Test '); await cleanupTestReservations('Concurrency '); await cleanupTestReservations('FEFO ');
    await cleanupBatchesLike('API-FEFO-'); await cleanupBatchesLike('API-EXPIRED-'); await cleanupBatchesLike('API-RETURN-');
    const cleanBoot=await request('/api/bootstrap',{headers});
    const stock=cleanBoot.data.inventory.find(item=>item.quantity-item.reserved>0);
    assert.ok(stock,'تست چرخه سفارش به موجودی قابل فروش نیاز دارد');
    const product=boot.data.products.find(item=>item.id===stock.productId);
    const expiredBatch=`API-EXPIRED-${Date.now()}`;
    const received=await request('/api/movements',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({type:'ورود خرید',productId:stock.productId,warehouseId:stock.warehouseId,locationId:stock.locationId,batch:expiredBatch,expiry:'2020-01-01',quantity:1})});
    expectStatus(received,201,'expired batch receipt');
    const expiredIssue=await request('/api/movements',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({type:'خروج فروش',productId:stock.productId,warehouseId:stock.warehouseId,locationId:stock.locationId,batch:expiredBatch,quantity:1})});
    expectStatus(expiredIssue,400,'expired stock issue'); assert.match(expiredIssue.data.error,/منقضی/); await cleanupBatch(expiredBatch);
    const returnBatch=`API-RETURN-${Date.now()}`;
    const returned=await request('/api/movements',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({type:'مرجوعی فروش',productId:stock.productId,warehouseId:stock.warehouseId,locationId:stock.locationId,batch:returnBatch,quantity:1})});
    expectStatus(returned,201,'sales return'); assert.equal(returned.data.type,'مرجوعی فروش'); await cleanupBatch(returnBatch);
    const fefoBatches=[`API-FEFO-LATE-${Date.now()}`,`API-FEFO-EARLY-${Date.now()}`];
    const baseAvailable=cleanBoot.data.inventory.filter(item=>item.productId===stock.productId&&item.warehouseId===stock.warehouseId).reduce((sum,item)=>sum+item.quantity-item.reserved,0);
    for (const [batch,expiry] of [[fefoBatches[0],'2099-12-31'],[fefoBatches[1],'2030-01-01']]) { const receipt=await request('/api/movements',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({type:'ورود خرید',productId:stock.productId,warehouseId:stock.warehouseId,locationId:stock.locationId,batch,expiry,quantity:1})}); expectStatus(receipt,201,`FEFO receipt ${batch}`); }
    const fefoOrder=await request('/api/orders',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({customer:`FEFO ${Date.now()}`,destination:'آدرس تست',product:product.name,quantity:baseAvailable+1,sourceWarehouseId:stock.warehouseId})}); expectStatus(fefoOrder,201,'FEFO order');
    const fefoReserve=await request(`/api/orders/${fefoOrder.data.id}/reserve`,{method:'POST',headers}); expectStatus(fefoReserve,200,'FEFO reserve');
    const afterFefo=await request('/api/bootstrap',{headers}); const early=afterFefo.data.inventory.find(item=>item.batch===fefoBatches[1]); const late=afterFefo.data.inventory.find(item=>item.batch===fefoBatches[0]); assert.equal(early.reserved,1,`earliest expiry must be reserved first: ${JSON.stringify({early,late})}`); assert.equal(late.reserved,0,'later expiry must remain unreserved');
    await request(`/api/orders/${fefoOrder.data.id}/release-reservation`,{method:'POST',headers}); await cleanupOrder(fefoOrder.data.id); for (const batch of fefoBatches) await cleanupBatch(batch);
    const order=await request('/api/orders',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({customer:`API Test ${Date.now()}`,destination:'آدرس تست',product:product.name,quantity:1,sourceWarehouseId:stock.warehouseId})});
    assert.equal(order.status,201); assert.equal(order.data.status,'ثبت‌شده');
    const invalid=await request(`/api/orders/${order.data.id}/status`,{method:'PATCH',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({status:'تحویل‌شده'})});
    expectStatus(invalid,400,'invalid transition');
    const reserved=await request(`/api/orders/${order.data.id}/reserve`,{method:'POST',headers});
    expectStatus(reserved,200,'reserve'); assert.equal(reserved.data.status,'تأییدشده');
    const released=await request(`/api/orders/${order.data.id}/release-reservation`,{method:'POST',headers});
    expectStatus(released,200,'release'); assert.equal(released.data.status,'ثبت‌شده');
    const reservedAgain=await request(`/api/orders/${order.data.id}/reserve`,{method:'POST',headers});
    expectStatus(reservedAgain,200,'reserve again'); assert.equal(reservedAgain.data.status,'تأییدشده');
    for (const status of ['در حال آماده‌سازی','بارگیری‌شده','ارسال‌شده']) {
      const changed=await request(`/api/orders/${order.data.id}/status`,{method:'PATCH',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({status})});
      expectStatus(changed,200,`status ${status}`); assert.equal(changed.data.status,status);
    }
    const proof=await request(`/api/orders/${order.data.id}/proof-of-delivery`,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({receiverName:'تحویل‌گیرنده تست',note:'تحویل سالم'})});
    expectStatus(proof,201,'proof of delivery'); assert.equal(proof.data.receiverName,'تحویل‌گیرنده تست');
    const delivery=await requestRaw(`/print/orders/${order.data.id}/delivery`,{headers});
    assert.equal(delivery.status,200,'delivery document should render'); assert.match(delivery.contentType,/text\/html/); assert.ok(delivery.body.byteLength>500);
    const invoice=await request(`/api/orders/${order.data.id}/invoice`,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({subtotal:100000,discount:10000,taxRate:0.1})});
    expectStatus(invoice,201,'create invoice'); assert.equal(invoice.data.total,99000);
    const invoiceRead=await request(`/api/orders/${order.data.id}/invoice`,{headers});
    expectStatus(invoiceRead,200,'read invoice'); assert.equal(invoiceRead.data.id,invoice.data.id);
    const pdf=await requestRaw(`/print/orders/${order.data.id}.pdf`,{headers});
    assert.equal(pdf.status,200,`pdf: expected 200, got ${pdf.status}`); assert.match(pdf.contentType,/application\/pdf/); assert.ok(pdf.body.byteLength>100);
    workflow={order:order.data.id,reservation:'reserve-release-reserve',finalStatus:'تحویل‌شده',invoice:invoice.data.number,pdf:pdf.body.byteLength};
    await cleanupOrder(order.data.id);
    const journal=await request('/api/accounting/journal-entries',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({fiscalPeriodId:'fp-1405',description:`API test ${Date.now()}`,lines:[{accountId:'acc-110',debit:1000,credit:0},{accountId:'acc-410',debit:0,credit:1000}]})});
    expectStatus(journal,201,'journal entry'); assert.equal(journal.data.status,'قطعی');
    const ledger=await request('/api/accounting/ledger?accountId=acc-110&fiscalPeriodId=fp-1405',{headers});
    expectStatus(ledger,200,'general ledger'); assert.ok(ledger.data.some(line=>line.number===journal.data.number));
    await cleanupJournal(journal.data.id);
    await cleanupTestReservations('Concurrency ');
    const refreshed=await request('/api/bootstrap',{headers});
    const available=refreshed.data.inventory.filter(item=>item.productId===stock.productId&&item.warehouseId===stock.warehouseId).reduce((sum,item)=>sum+item.quantity-item.reserved,0);
    assert.ok(available>0,'concurrency test requires available stock');
    const concurrentOrders=[];
    for (const suffix of ['A','B']) {
      const created=await request('/api/orders',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({customer:`Concurrency ${suffix} ${Date.now()}`,destination:'آدرس تست',product:product.name,quantity:available,sourceWarehouseId:stock.warehouseId})});
      expectStatus(created,201,`concurrency order ${suffix}`); concurrentOrders.push(created.data.id);
    }
    const reservations=await Promise.all(concurrentOrders.map(id=>request(`/api/orders/${id}/reserve`,{method:'POST',headers})));
    assert.equal(reservations.filter(result=>result.status===200).length,1,`only one concurrent full-stock reservation may succeed: ${JSON.stringify(reservations)}`);
    assert.equal(reservations.filter(result=>result.status===400).length,1,`the losing concurrent reservation must be rejected: ${JSON.stringify(reservations)}`);
    await cleanupOrders(concurrentOrders);
  }
  console.log('API tests passed:', {health:health.status, login:login.status, me:me.status, bootstrapProducts:boot.data.products.length, unknownBarcode:unknown.status, workflow});
}
main().catch(e=>{console.error('API smoke tests failed:',e.message);process.exit(1)});
