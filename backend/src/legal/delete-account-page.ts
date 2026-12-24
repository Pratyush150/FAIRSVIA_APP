import { BRAND_NAME } from '../common/brand';

/**
 * Self-contained, no external assets: inline style + script only, talking to
 * the same-origin API. Google Play's Data safety form needs a web URL where a
 * user can delete their account without the app; this page does it through
 * the same endpoints the app uses (code sign-in, then DELETE /users/me), so it
 * deletes exactly what in-app deletion deletes and refuses the same cases
 * (ride in progress, unwithdrawn driver earnings).
 */
export const DELETE_PAGE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export interface DeletePageOptions {
  email: boolean;
  phone: boolean;
  codeLength: number;
  privacyUrl?: string;
}

export function deleteAccountPageHtml(opts: DeletePageOptions): string {
  // Email whenever phone isn't on, so the page never renders with no way in.
  const email = opts.email || !opts.phone;
  const phone = opts.phone;
  const len = Math.min(Math.max(Math.trunc(opts.codeLength) || 6, 4), 8);
  const privacy = opts.privacyUrl && /^https:\/\//.test(opts.privacyUrl)
    ? `<p class="small">How we handle your data: <a href="${opts.privacyUrl.replace(/["<>]/g, '')}" rel="noopener">Privacy Policy</a>.</p>`
    : '';
  const how = email && phone ? 'email address or phone number' : email ? 'email address' : 'phone number';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Delete your ${BRAND_NAME} account</title>
<style>
:root{--ink:#0f1720;--muted:#5b6672;--bg:#f6f7f9;--card:#fff;--accent:#1B4FD8;--danger:#b42318;--line:#dfe3e8}
@media (prefers-color-scheme:dark){:root{--ink:#e9eef3;--muted:#a3adb8;--bg:#0f1418;--card:#182027;--line:#2a343d;--accent:#5B9DFF}}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:520px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:1.5rem;margin:8px 0 4px}p{line-height:1.5}.small{font-size:.9rem;color:var(--muted)}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;margin-top:16px}
label{display:block;font-weight:600;margin:10px 0 6px}
input{width:100%;font-size:1.05rem;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink)}
button{margin-top:14px;width:100%;padding:13px;font-size:1rem;font-weight:600;border:0;border-radius:999px;background:var(--accent);color:#fff;cursor:pointer}
button.danger{background:var(--danger)}button.link{background:none;color:var(--accent);margin-top:8px;padding:6px}
button:disabled{opacity:.55;cursor:default}
.msg{margin-top:12px;font-weight:600}.err{color:var(--danger)}.ok{color:var(--accent)}
.hidden{display:none}.check{display:flex;gap:10px;align-items:flex-start;margin-top:12px}.check input{width:auto;margin-top:4px}
</style></head><body><main>
<h1>Delete your ${BRAND_NAME} account</h1>
<p>You can also do this in the app: <b>Account &rarr; Delete account</b>. Riders and drivers both use this page.</p>
<div class="card">
<p><b>What is deleted:</b> your name, email address, phone number, photo, saved places, saved cards (also removed from our payment processor, Stripe), emergency contacts, notifications, favourites and push-notification tokens; for drivers, licence, plate and vehicle details.</p>
<p><b>What is kept, and why:</b> records of completed trips and payments, without your name or contact details attached, because tax and payment law require us to keep them. A driver's payout account at Stripe is kept by Stripe under its own legal retention.</p>
<p class="small">You can't delete during a ride, or as a driver with earnings not yet withdrawn. Finish or withdraw first.</p>
${privacy}
</div>
<div class="card" id="step-id">
${email ? `<div id="by-email"><label for="email">Your email address</label>
<input id="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com"></div>` : ''}
${phone ? `<div id="by-phone"${email ? ' class="hidden"' : ''}><label for="phone">Your phone number</label>
<input id="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+1 555 123 4567"></div>` : ''}
<p class="small">We'll send a one-time code to the ${how} on your account to confirm it's you.</p>
<button id="send">Send code</button>
${email && phone ? '<button class="link" id="switch" type="button">Use my phone number instead</button>' : ''}
<div class="msg" id="m1" role="status"></div>
</div>
<div class="card hidden" id="step-code">
<label for="code">${len}-digit code</label>
<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="${len}">
<div class="check"><input type="checkbox" id="sure"><label for="sure" style="margin:0;font-weight:400">I understand this permanently deletes my account and can't be undone.</label></div>
<button class="danger" id="del" disabled>Delete my account</button><div class="msg" id="m2" role="status"></div>
</div>
<div class="card hidden" id="done"><p class="ok"><b>Your account has been deleted.</b></p><p>You can sign up again at any time; it will be a new account.</p></div>
</main>
<script>
(function(){
  var API = '/api/v1', LEN = ${len};
  var mode = ${email ? "'email'" : "'phone'"}, id = '';
  function $(x){return document.getElementById(x)}
  function say(el,text,bad){el.textContent=text;el.className='msg '+(bad?'err':'ok')}
  async function call(path,opts){
    var r = await fetch(API+path, Object.assign({headers:{'Content-Type':'application/json'}},opts||{}));
    var body = null; try{ body = await r.json(); }catch(e){}
    if(!r.ok){ var m = body && body.message; throw new Error(Array.isArray(m)?m.join(', '):(m||'Something went wrong. Please try again.')); }
    return body;
  }
  if($('switch')) $('switch').onclick = function(){
    mode = mode==='email' ? 'phone' : 'email';
    $('by-email').classList.toggle('hidden', mode!=='email');
    $('by-phone').classList.toggle('hidden', mode!=='phone');
    this.textContent = mode==='email' ? 'Use my phone number instead' : 'Use my email address instead';
    say($('m1'),'');
  };
  $('send').onclick = async function(){
    var body;
    if(mode==='email'){
      id = $('email').value.trim();
      if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(id)){ say($('m1'),'Enter the email address you sign in with.',true); return; }
      body = {email:id};
    } else {
      id = $('phone').value.replace(/[\\s()-]/g,'');
      if(!/^\\+[1-9]\\d{7,14}$/.test(id)){ say($('m1'),'Enter your number with the country code, e.g. +1 555 123 4567.',true); return; }
      body = {phone:id};
    }
    this.disabled = true; say($('m1'),'Sending…');
    try{ await call(mode==='email'?'/auth/email/request':'/auth/otp/request',{method:'POST',body:JSON.stringify(body)});
      say($('m1'),'Code sent.'); $('step-code').classList.remove('hidden'); $('code').focus();
    }catch(e){ say($('m1'),e.message,true); }
    this.disabled = false;
  };
  function ready(){ $('del').disabled = !($('sure').checked && new RegExp('^\\\\d{'+LEN+'}$').test($('code').value)); }
  $('sure').onchange = ready; $('code').oninput = ready;
  $('del').onclick = async function(){
    this.disabled = true; say($('m2'),'Deleting…');
    try{
      var verify = mode==='email'
        ? call('/auth/email/verify',{method:'POST',body:JSON.stringify({email:id,code:$('code').value})})
        : call('/auth/otp/verify',{method:'POST',body:JSON.stringify({phone:id,code:$('code').value})});
      var auth = await verify;
      await call('/users/me',{method:'DELETE',headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.accessToken}});
      $('step-id').classList.add('hidden'); $('step-code').classList.add('hidden'); $('done').classList.remove('hidden');
    }catch(e){ say($('m2'),e.message,true); ready(); }
  };
})();
</script>
</body></html>`;
}
