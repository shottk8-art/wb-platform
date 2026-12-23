import {readOzonDaily,readOzonUnit,readOzonMonths} from './ozon.ts';
import {readOverviewDates} from './overview-dates.ts';
import {saveManualExpenseDates} from './manual-expenses.ts';
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ApiError, upstreamError, validateKey, validatePeriod, validateShopId } from "./core.ts";
import { authorizeShop } from './access.ts';
import { operatorAction } from './operator.ts';
import {requireSections,actionSections} from './sections.ts';
import { processPage } from './process.ts';
import {collectFunnel} from './chart-collection.ts';
import {readCharts} from './charts.ts';
import { orderPage, cabinetPeriod, processCabinetSource, readCabinet, readCabinetTrend, readCabinetStatus, monthSettings } from './cabinet.ts';
import { readDaily } from './daily.ts';
import { readUnit } from './unit.ts';
import { stocksAction, processStocks, queueForecastRecovery } from './stocks.ts';
import { readMediaHistoryResponse } from './media.ts';
import {deferRequest,retrySeconds} from './rate-limit.ts';
import {processPromoPage,promoAction} from './promocodes.ts';
import {loyaltyAction} from './loyalty.ts';

const CONNECTION_COLUMNS = "seller_id,seller_name,expires_at,checked_at,next_request_at";
const JOB_COLUMNS = "id,date_from,date_to,cursor_id,status,summary,row_count,error_message,updated_at";
const allowedOrigins = new Set(["https://wb-platform.netlify.app", "http://127.0.0.1:3000", "http://localhost:3000"]);

async function wbFetch(token: string, url: string, body?: unknown) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(25000), redirect: "error",
    });
  } catch { throw new ApiError(502, "Не удалось связаться с WB. Попробуйте позже"); }
  if (!response.ok) {
    // Never return or log upstream bodies: they can contain credentials / PII.
    const retry = retrySeconds(response.headers);
    await response.body?.cancel();
    throw upstreamError(response.status, retry);
  }
  if (response.status === 204) return null;
  try {
    if(url==='https://advert-media-api.wildberries.ru/adv/v1/stats' && Array.isArray(body) && body.length===1 && !body[0]?.interval)return await readMediaHistoryResponse(response);
    return await response.json();
  } catch { throw new ApiError(502, "Не удалось прочитать ответ WB"); }
}
async function verifyConnection(token: string) {
  const seller = await wbFetch(token, "https://common-api.wildberries.ru/api/v1/seller-info");
  if (!seller || typeof seller.sid !== "string" || typeof seller.name !== "string") throw new ApiError(502, "WB не вернул данные продавца");
  await wbFetch(token, "https://finance-api.wildberries.ru/ping");
  return { seller_id: seller.sid, seller_name: String(seller.tradeMark || seller.name).slice(0, 300) };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const cors = {
    ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
    "Cache-Control": "no-store", "Content-Type": "application/json",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body,(key,value)=>key==='article_ads'?undefined:value), { status, headers: cors });
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Доступ запрещён" }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Метод не поддерживается" }, 405);
  try {
    if(req.headers.has('X-WB-Chart-Lease')){
      if(origin)throw new ApiError(403,'Доступ запрещён');
      const lease=validateShopId(req.headers.get('X-WB-Chart-Lease'));
      const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
      return json(await collectFunnel(admin,lease,wbFetch,orderPage));
    }
    if(req.headers.has('X-WB-Promo-Lease')){
      if(origin)throw new ApiError(403,'Доступ запрещён');
      const lease=validateShopId(req.headers.get('X-WB-Promo-Lease')),raw=await req.text();if(raw.length>1000)throw new ApiError(400,'Некорректный запрос');
      let body;try{body=JSON.parse(raw);}catch{throw new ApiError(400,'Некорректный запрос');}
      const id=validateShopId(body?.job_id),admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
      const {data:jobs,error}=await admin.rpc('wb_promo_accept_lease',{p_job_id:id,p_lease:lease});
      if(error||!jobs?.[0])throw new ApiError(403,'Доступ запрещён');
      try{return json(await processPromoPage(admin,jobs[0],wbFetch));}
      finally{await admin.from('wb_promo_jobs').update({lease_token:null,lease_until:null,lease_used_at:null}).eq('id',id).eq('lease_token',lease);}
    }
    if(req.headers.has('X-WB-Stock-Lease')) {
      if(origin)throw new ApiError(403,'Доступ запрещён');
      const lease=validateShopId(req.headers.get('X-WB-Stock-Lease')),text=await req.text();
      if(text.length>1000)throw new ApiError(400,'Некорректный запрос');
      let body;try{body=JSON.parse(text);}catch{throw new ApiError(400,'Некорректный запрос');}
      const shopId=validateShopId(body?.shop_id);
      const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
      const {data:states,error}=await admin.rpc('wb_stock_accept_lease',{p_shop_id:shopId,p_lease:lease});
      if(error||!states?.[0])throw new ApiError(403,'Доступ запрещён');
      try{return json(await processStocks(admin,states[0]));}
      finally{await admin.from('wb_stock_snapshots').update({lease_token:null,lease_until:null,lease_used_at:null}).eq('shop_id',shopId).eq('lease_token',lease);}
    }
    // One-use, expiring capability issued only by private DB scheduler. Never
    // expose it to a browser or accept a public/anon key as worker authorization.
    if (req.headers.has('X-WB-Worker-Lease')) {
      if (origin) throw new ApiError(403, 'Доступ запрещён');
      const lease = validateShopId(req.headers.get('X-WB-Worker-Lease'));
      const text = await req.text();
      if (text.length > 1000) throw new ApiError(400, 'Некорректный запрос');
      let body;
      try { body = JSON.parse(text); } catch { throw new ApiError(400, 'Некорректный запрос'); }
      const jobId = validateShopId(body?.job_id);
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
      const { data: jobs, error } = await admin.rpc('wb_api_accept_lease', { p_job_id: jobId, p_lease: lease });
      if (error || !jobs?.[0]) throw new ApiError(403, 'Доступ запрещён');
      const job = jobs[0];
      try {
        const result = job.summary?.pilot && job.summary.pilot.stage !== 'finance'
          ? await processCabinetSource(admin, job, wbFetch)
          : await processPage(admin, job, job.shop_id, wbFetch);
        return json({ processed: true, ...result });
      } catch (e) {
        const message = e instanceof ApiError ? e.message : 'Ошибка фоновой загрузки';
        const limited = e instanceof ApiError && e.status === 429;
        const failures = Number(job.failure_count || 0) + (limited ? 0 : 1);
        const retryable = limited || (!(e instanceof ApiError && e.status === 400) && failures < 5);
        const seconds = limited ? e.retryAfter : Math.min(3600, 120 * 2 ** failures);
        await deferRequest(admin,job.shop_id,seconds,limited);
        await admin.from('wb_api_preview_jobs').update({ status: retryable ? 'loading' : 'error', failure_count: failures, error_message: message, updated_at: new Date().toISOString() }).eq('id', jobId).eq('lease_token', lease);
        return json({ processed: false, retry_after: retryable ? seconds : 0 });
      } finally {
        await admin.from('wb_api_preview_jobs').update({ lease_token: null, lease_until: null, lease_used_at: null }).eq('id', jobId).eq('lease_token', lease);
      }
    }
    const authHeader = req.headers.get("Authorization") || "";
    if (!/^Bearer\s+\S+$/i.test(authHeader)) throw new ApiError(401, "Войдите в платформу");
    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await userClient.auth.getUser();
    if (authError || !auth.user) throw new ApiError(401, "Сессия истекла. Войдите заново");
    const requestText = await req.text();
    if (requestText.length > 64000) throw new ApiError(400, "Слишком большой запрос");
    let body;
    try { body = JSON.parse(requestText); } catch { throw new ApiError(400, "Некорректный запрос"); }
    if (!body || typeof body !== "object") throw new ApiError(400, "Некорректный запрос");
    if(body.action!=='manual_expenses_save'&&requestText.length>16000)throw new ApiError(400,'Слишком большой запрос');
    const shopId = validateShopId(body.shop_id);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    if(typeof body.action==='string'&&body.action.startsWith('promocodes_'))return json(await promoAction(admin,auth.user.id,shopId,body));
    if(['stocks','stocks_refresh','stocks_settings','stocks_tracking','stocks_connection','stocks_work','stocks_viewers'].includes(body.action))return json(await stocksAction(admin,auth.user.id,shopId,body));
    const shop = await authorizeShop(admin,shopId,auth.user.id,body.action);
    if(['operator_status','operator_config','operator_run','operator_review','operator_history'].includes(body.action)){
      await requireSections(admin,auth.user.id,['settings']);
      return json(await operatorAction(admin,shop,auth.user.id,body));
    }
    await requireSections(admin,auth.user.id,actionSections(body.action));
    if(['loyalty_read','loyalty_prepare'].includes(body.action))return json(await loyaltyAction(admin,shopId,body));
    if(body.action==='charts'){
      let stocks=true;
      try{await requireSections(admin,auth.user.id,['stocks']);}
      catch(e){if(!(e instanceof ApiError&&e.status===403))throw e;stocks=false;}
      return json(await readCharts(admin,shopId,body,stocks));
    }
    if(body.action==='overview_dates')return json(await readOverviewDates(admin,shopId,body));
    if(body.action==='manual_expenses_save')return json(await saveManualExpenseDates(admin,shopId,body));
    if(['daily','daily_start','unit','ozon_months'].includes(body.action)) {
      // The section grant is checked above; shop membership is still mandatory.
      if(body.marketplace && !['wildberries','ozon'].includes(body.marketplace))throw new ApiError(400,'Неизвестная площадка');
      if(body.action==='ozon_months')return json(await readOzonMonths(admin,shopId));
      if(body.marketplace==='ozon'){
        if(body.action==='daily_start')throw new ApiError(409,'Ozon обновляется из отчёта по начислениям');
        if(body.action==='daily')return json(await readOzonDaily(admin,shopId,body.month));
        return json(await readOzonUnit(admin,shopId,body.month,body.month_to||body.month,body.from!==undefined||body.to!==undefined?{dateFrom:body.from,dateTo:body.to}:undefined));
      }

      if(body.action==='daily')return json(await readDaily(admin,shopId,cabinetPeriod(body.month)));
      if(body.action==='unit')return json(await readUnit(admin,shopId,body.month,body.month_to || body.month,body.from!==undefined||body.to!==undefined?{dateFrom:body.from,dateTo:body.to}:undefined));
      // Reuse the durable, rate-limited queue and its existing refresh snapshot.
      // No credentials or raw rows are exposed to the experimental screen.
      body.action='cabinet_start';
      body.refresh=true;
    }

    const readConnection = async () => {
      const { data, error } = await admin.from("wb_api_connections").select(CONNECTION_COLUMNS).eq("shop_id", shopId).maybeSingle();
      if (error) throw new ApiError(500, "Не удалось прочитать настройки API");
      if (!data) return null;
      // This integration accepts personal keys only. Status reads must never
      // decrypt credentials; WB authenticates keys on connect/check/work.
      return { ...data, key_type: 'personal', finance_interval_seconds: 60 };
    };
    const readJob = async (jobId: string) => {
      const { data, error } = await admin.from("wb_api_preview_jobs").select(JOB_COLUMNS).eq("id", jobId).eq("shop_id", shopId).maybeSingle();
      if (error || !data) throw new ApiError(404, "Выгрузка не найдена в этом магазине");
      return data;
    };
    const claim = async (kind: string) => {
      const { data, error } = await admin.rpc("wb_api_claim_request", { p_shop_id: shopId, p_kind: kind });
      if (error) throw new ApiError(500, "Не удалось начать запрос к WB");
      return Number(data) || 0;
    };
    const key = async () => {
      const { data, error } = await admin.rpc("wb_api_read_key", { p_shop_id: shopId });
      if (error || !data) throw new ApiError(400, "Сначала подключите API магазина");
      return String(data);
    };
    if (body.action === 'cabinet_status') return json(await readCabinetStatus(admin,shopId));
    if (body.action === 'cabinet_trend') {
      return json({ trend: await readCabinetTrend(admin, shopId) });
    }
    if (body.action === 'cabinet_settings') {
      const period = cabinetPeriod(body.month), settings = monthSettings(body);
      const { error } = await admin.from('wb_api_month_settings').upsert({shop_id:shopId,month:period.dateFrom,...settings,updated_at:new Date().toISOString()}, {onConflict:'shop_id,month'});
      if(error?.message?.includes('Итог месяца'))throw new ApiError(409,'Итог меньше расходов с датой. Измените записи в разделе «Обзор».');
      if (error) throw new ApiError(500, 'Не удалось сохранить расходы месяца');
      return json({ cabinet: await readCabinet(admin, shopId, period) });
    }
    // Pure reads never decrypt the WB key or call an upstream API.
    const connection = body.action === 'cabinet' ? null : await readConnection();
    if (body.action === 'cabinet' || body.action === 'cabinet_start') {
      const period = cabinetPeriod(body.month);
      if (body.action === 'cabinet') return json({ cabinet: await readCabinet(admin, shopId, period), ...await readCabinetStatus(admin,shopId) });
      if (!connection) throw new ApiError(400, 'Сначала подключите персональный ключ в настройках');
      const cabinet = await readCabinet(admin, shopId, period);
      if (cabinet.refresh_job?.status === 'loading' || cabinet.job?.status === 'loading' || (cabinet.complete && body.refresh !== true)) return json({ cabinet, cached: cabinet.complete });
      if (cabinet.job?.status === 'complete' && cabinet.finance && cabinet.sources.orders?.status === 'downloaded' && cabinet.sources.ads?.status === 'downloaded' && cabinet.sources.media?.status !== 'downloaded' && body.refresh !== true) {
        // Upgrade a saved month without downloading finance/orders/ads again.
        const { data: oldJob, error: readError } = await admin.from('wb_api_preview_jobs').select('summary').eq('id', cabinet.job.id).eq('shop_id', shopId).single();
        if (readError) throw new ApiError(500, 'Не удалось продолжить загрузку месяца');
        const summary = structuredClone(oldJob.summary);
        summary.pilot = { ...summary.pilot, stage: 'media_list', finance_complete: true };
        summary.api_sources = { ...summary.api_sources, media: { status: 'loading', date_from: period.dateFrom, date_to: period.dateTo, amount: null, campaign_ids: [], list_offset: 0 } };
        const { error } = await admin.from('wb_api_preview_jobs').update({summary,status:'loading',failure_count:0,error_message:null,updated_at:new Date().toISOString()}).eq('id',cabinet.job.id).eq('shop_id',shopId).eq('status','complete');
        if (error) throw new ApiError(500, 'Не удалось начать загрузку WB Медиа');
      } else if (cabinet.job?.status === 'error' && body.refresh !== true && cabinet.job.stage !== 'done') {
        const { data: oldJob, error: readError } = await admin.from('wb_api_preview_jobs').select('summary').eq('id', cabinet.job.id).eq('shop_id', shopId).single();
        if (readError || !oldJob) throw new ApiError(500, 'Не удалось продолжить загрузку месяца');
        const summary = structuredClone(oldJob.summary);
        if (summary?.api_sources?.media) summary.api_sources.media.pending_count = 0;
        const { error } = await admin.from('wb_api_preview_jobs').update({ summary, status: 'loading', failure_count: 0, error_message: null }).eq('id', cabinet.job.id).eq('shop_id', shopId);
        if (error) throw new ApiError(500, 'Не удалось возобновить загрузку');
      } else {
        const { error } = await admin.rpc('wb_api_queue_month',{p_shop_id:shopId,p_month:period.dateFrom,p_refresh:body.refresh === true});
        if (error) throw new ApiError(500, 'Не удалось начать загрузку');
      }
      return json({ cabinet: await readCabinet(admin, shopId, period), background: true });
    }
    if (body.action === "status") {
      const { data: jobs, error } = await admin.from("wb_api_preview_jobs").select('id,date_from,date_to,status,row_count,error_message,updated_at').eq("shop_id", shopId).order("created_at", { ascending: false }).limit(1);
      if (error) throw new ApiError(500, "Не удалось прочитать статус загрузки");
      return json({ connection, job: jobs?.[0] || null });
    }
    if (body.action === "connect") {
      const { token, expiresAt } = validateKey(body.api_key);
      if (connection) {
        const wait = await claim("check");
        if (wait) throw new ApiError(429, "Повторите проверку чуть позже", wait);
      }
      const seller = await verifyConnection(token);
      if (connection && connection.seller_id !== seller.seller_id) throw new ApiError(409, "Это ключ другого продавца. Сначала отключите текущее подключение");
      const { error } = await admin.rpc("wb_api_save_key", { p_shop_id: shopId, p_key: token, p_seller_id: seller.seller_id, p_seller_name: seller.seller_name, p_expires_at: expiresAt });
      if (error) throw new ApiError(error.code === "23505" ? 409 : 500, error.code === "23505" ? "Этот продавец WB уже подключён к другому магазину платформы" : "Не удалось сохранить ключ");
      const {error: queueError} = await admin.rpc('wb_api_queue_shop_history',{p_shop_id:shopId});
      if (queueError) throw new ApiError(500,'Ключ сохранён. Не удалось запустить историю; очередь повторит запуск автоматически');
      await queueForecastRecovery(admin,shopId);
      return json({ connection: await readConnection() });
    }
    if (!connection) throw new ApiError(400, "Сначала подключите API магазина");
    if (body.action === "check") {
      const wait = await claim("check");
      if (wait) throw new ApiError(429, "Повторите проверку чуть позже", wait);
      const seller = await verifyConnection(await key());
      if (seller.seller_id !== connection.seller_id) throw new ApiError(409, "Продавец WB изменился. Подключите ключ заново");
      const { error } = await admin.from("wb_api_connections").update({ checked_at: new Date().toISOString(), seller_name: seller.seller_name }).eq("shop_id", shopId);
      if (error) throw new ApiError(500, "Не удалось сохранить статус проверки");
      return json({ connection: await readConnection() });
    }
    if (body.action === "disconnect") {
      const { error } = await admin.from("wb_api_connections").delete().eq("shop_id", shopId);
      if (error) throw new ApiError(500, "Не удалось отключить API");
      return json({ connection: null, job: null });
    }
    if (body.action === "preview_start") {
      const period = validatePeriod(body.date_from, body.date_to);
      const { data: existing, error: existingError } = await admin.from("wb_api_preview_jobs").select(JOB_COLUMNS)
        .eq("shop_id", shopId).eq("date_from", period.dateFrom).eq("date_to", period.dateTo).order("created_at", { ascending: false }).limit(1);
      if (existingError) throw new ApiError(500, "Не удалось проверить прошлую загрузку");
      if (existing?.[0] && !(body.refresh === true && existing[0].status === "complete")) {
        if (existing[0].status === 'error') {
          await admin.from('wb_api_preview_jobs').update({ status: 'loading', failure_count: 0, error_message: null }).eq('id', existing[0].id).eq('shop_id', shopId);
          return json({ job: await readJob(existing[0].id) });
        }
        return json({ job: existing[0], cached: existing[0].status === "complete" });
      }
      const { data, error } = await admin.from("wb_api_preview_jobs").insert({ shop_id: shopId, date_from: period.dateFrom, date_to: period.dateTo }).select(JOB_COLUMNS).single();
      if (error?.code === '23505') {
        const { data: active } = await admin.from('wb_api_preview_jobs').select(JOB_COLUMNS).eq('shop_id', shopId).eq('date_from', period.dateFrom).eq('date_to', period.dateTo).eq('status', 'loading').limit(1);
        if (active?.[0]) return json({ job: active[0] });
      }
      if (error) throw new ApiError(500, "Не удалось создать тестовую загрузку");
      return json({ job: data });
    }
    if (body.action !== "preview_step") throw new ApiError(400, "Неизвестное действие");
    const jobId = validateShopId(body.job_id);
    const job = await readJob(jobId);
    if (job.status === "complete") return json({ job, cached: true });
    // Compatibility for an already open old frontend: status only. It must not
    // compete with the server worker for the seller's quota or advance a cursor.
    return json({ job, background: true, retry_after: Math.max(15, Math.ceil((Date.parse(connection.next_request_at) - Date.now()) / 1000)) });
  } catch (e) {
    // No error objects / request bodies in logs: this endpoint handles credentials.
    return json({ error: e instanceof ApiError ? e.message : "Ошибка подключения API. Попробуйте позже", retry_after: e instanceof ApiError ? e.retryAfter : 0 }, e instanceof ApiError ? e.status : 500);
  }
});
