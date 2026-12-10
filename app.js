const API = window.UN_CONFIG?.API_BASE || '';
let token = localStorage.getItem('un_token') || '';
let role = localStorage.getItem('un_role') || '';
let currentCountry = null;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 3000);
}

// ---------------------------------------------------------
// تابع اصلی ارتباط با سرور (اصلاح شده برای دور زدن CORS)
// ---------------------------------------------------------
async function api(action, data = {}, method = 'POST') {
    if (!API || API.includes('YOUR-PHP-HOST')) {
        throw Error('ابتدا آدرس API را در frontend/config.js تنظیم کن.');
    }

    let url = API + '?action=' + encodeURIComponent(action);
    
    // توکن را به عنوان پارامتر به آدرس اضافه می‌کنیم تا هدر Authorization حذف شود
    if (token) {
        url += '&token=' + encodeURIComponent(token);
    }

    const options = {
        method: method,
        headers: {
            'Content-Type': 'text/plain' // text/plain باعث می‌شود مرورگر درخواست OPTIONS نفرستد
        }
    };

    if (method !== 'GET' && method !== 'HEAD') {
        options.body = JSON.stringify(data);
    }

    const r = await fetch(url, options);
    const j = await r.json();
    
    if (!r.ok) throw Error(j.error || 'خطای ارتباط با سرور');
    return j;
}

function show(id) {
    ['loginView', 'adminLoginView', 'adminSetupView', 'dashboardView', 'adminView'].forEach(x => {
        $(x).classList.toggle('hidden', x !== id);
    });
    $('logout').classList.toggle('hidden', !token);
}

async function boot() {
    try {
        const s = await api('setup_status', {}, 'GET');
        if (!s.admin_configured) {
            show('adminSetupView');
            return;
        }
    } catch (e) {
        toast(e.message);
        show('loginView');
        return;
    }

    if (token) {
        try {
            const m = await api('me', {}, 'GET');
            role = m.role;
            if (role === 'admin') {
                show('adminView');
                await loadAdmin();
            } else {
                currentCountry = m.country;
                show('dashboardView');
                await loadCountry();
            }
            return;
        } catch (e) {
            token = '';
            localStorage.clear();
        }
    }
    show('loginView');
}

$('countryLogin').onsubmit = async e => {
    e.preventDefault();
    try {
        const r = await api('login_country', { code: $('countryCode').value });
        saveAuth(r);
        currentCountry = r.country;
        show('dashboardView');
        await loadCountry();
    } catch (e) { toast(e.message); }
};

$('showAdmin').onclick = () => show('adminLoginView');
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => show(b.dataset.view));

$('adminLogin').onsubmit = async e => {
    e.preventDefault();
    try {
        const r = await api('login_admin', { username: $('adminUser').value, password: $('adminPass').value });
        saveAuth(r);
        show('adminView');
        await loadAdmin();
    } catch (e) { toast(e.message); }
};

$('adminSetup').onsubmit = async e => {
    e.preventDefault();
    try {
        await api('setup_admin', { username: $('setupUser').value, password: $('setupPass').value });
        toast('حساب مدیر ساخته شد؛ اکنون وارد شوید.');
        show('adminLoginView');
    } catch (e) { toast(e.message); }
};

function saveAuth(r) {
    token = r.token;
    role = r.role;
    localStorage.setItem('un_token', token);
    localStorage.setItem('un_role', role);
}

$('logout').onclick = async () => {
    try { await api('logout'); } catch {}
    token = ''; role = ''; currentCountry = null;
    localStorage.clear();
    show('loginView');
};

$('refresh').onclick = loadCountry;
$('adminRefresh').onclick = loadAdmin;

async function loadCountry() {
    const c = currentCountry;
    if (!c) return;
    $('countryTitle').textContent = c.name;
    $('countryFlag').textContent = c.flag || '🏳️';
    
    const r = await api('resolutions', {}, 'GET');
    const list = r.resolutions;
    
    $('countryStats').innerHTML = `
        <div class="stat"><strong>${list.filter(x => x.status === 'open').length}</strong><span>رأی‌گیری فعال</span></div>
        <div class="stat"><strong>${list.filter(x => x.my_vote).length}</strong><span>رأی‌های ثبت‌شده</span></div>
        <div class="stat"><strong>${list.length}</strong><span>کل موضوعات</span></div>`;
        
    $('resolutionList').innerHTML = list.length ? list.map(cardHTML).join('') : '<div class="panel muted">هنوز قطعنامه یا انتخاباتی منتشر نشده است.</div>';
    bindVotes();
}

function cardHTML(r) {
    const closed = r.status !== 'open';
    return `<article class="resolution">
        <span class="tag ${closed ? '' : 'open'}">${r.kind === 'election' ? 'انتخابات' : 'قطعنامه'} · ${closed ? 'بسته' : 'در حال رأی‌گیری'}</span>
        <h3>${esc(r.title)}</h3>
        <p>${esc(r.description)}</p>
        <div class="counts">موافق ${r.yes_count} · مخالف ${r.no_count} · ممتنع ${r.abstain_count} · ${r.vetoed ? 'وتو شده' : r.result === 'passed' ? 'تصویب‌شده' : r.result === 'rejected' ? 'ردشده' : 'در انتظار نتیجه'}</div>
        ${r.veto_enabled ? '<p>حق وتوی اعضای دائم شورای امنیت فعال است.</p>' : ''}
        <div class="vote-row">
            ${[['yes','موافق'],['no','مخالف'],['abstain','ممتنع']].map(([v, l]) => 
                `<button data-vote="${v}" data-id="${r.id}" ${closed ? 'disabled' : ''} ${r.my_vote === v ? 'style="background:#111;color:#fff"' : ''}>${l}${r.my_vote === v ? ' ✓' : ''}</button>`
            ).join('')}
        </div>
    </article>`;
}

function bindVotes() {
    document.querySelectorAll('[data-vote]').forEach(b => b.onclick = async () => {
        try {
            await api('vote', { resolution_id: Number(b.dataset.id), choice: b.dataset.vote });
            toast('رأی شما ثبت شد.');
            await loadCountry();
        } catch (e) { toast(e.message); }
    });
}

$('countryCreate').onsubmit = async e => {
    e.preventDefault();
    try {
        const r = await api('create_country', { name: $('newCountry').value, flag: $('newFlag').value, permanent: $('permanent').checked });
        $('newCode').textContent = r.access_code;
        $('newCode').classList.remove('hidden');
        $('countryCreate').reset();
        $('newFlag').value = '🏳️';
        await loadAdmin();
        toast('کشور ایجاد شد؛ کد را امن به بازیکن بده.');
    } catch (e) { toast(e.message); }
};

$('resolutionCreate').onsubmit = async e => {
    e.preventDefault();
    try {
        await api('create_resolution', { title: $('resTitle').value, description: $('resDescription').value, kind: $('resKind').value, deadline: $('resDeadline').value || null, veto_enabled: $('vetoEnabled').checked });
        $('resolutionCreate').reset();
        $('vetoEnabled').checked = true;
        toast('رأی‌گیری منتشر شد.');
        await loadAdmin();
    } catch (e) { toast(e.message); }
};

async function loadAdmin() {
    const [c, r] = await Promise.all([api('countries', {}, 'GET'), api('resolutions', {}, 'GET')]);
    
    $('countriesList').innerHTML = `<table>
        <thead><tr><th>کشور</th><th>عضویت دائم</th><th>تاریخ عضویت</th></tr></thead>
        <tbody>${c.countries.map(x => `<tr><td>${esc(x.flag_emoji)} ${esc(x.name)}</td><td>${x.is_permanent_member ? 'بله · حق وتو' : 'خیر'}</td><td>${esc(x.created_at)}</td></tr>`).join('')}</tbody>
    </table>`;
    
    $('adminResolutionList').innerHTML = r.resolutions.length ? r.resolutions.map(x => `<article class="resolution">
        <div class="admin-card-actions"><span class="tag ${x.status === 'open' ? 'open' : ''}">${x.status === 'open' ? 'باز' : 'بسته'}</span><b>#${x.id}</b></div>
        <h3>${esc(x.title)}</h3>
        <p>${esc(x.description)}</p>
        <div class="counts">موافق ${x.yes_count} · مخالف ${x.no_count} · ممتنع ${x.abstain_count} · ${x.vetoed ? 'وتو شده' : x.result === 'passed' ? 'تصویب‌شده' : x.result === 'rejected' ? 'ردشده' : 'در انتظار نتیجه'}</div>
        ${x.status === 'open' ? `<button class="btn small" data-close="${x.id}">بستن رأی‌گیری</button>` : ''}
    </article>`).join('') : '<div class="panel muted">موردی وجود ندارد.</div>';
    
    document.querySelectorAll('[data-close]').forEach(b => b.onclick = async () => {
        try {
            await api('close_resolution', { id: Number(b.dataset.close) });
            toast('رأی‌گیری بسته شد.');
            await loadAdmin();
        } catch (e) { toast(e.message); }
    });
}

boot();