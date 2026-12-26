(() => {
  'use strict';

  const form = document.getElementById('orderForm');
  // Each landing page declares its own offers on the form: data-offers='{"1":1900,...}'
  const OFFERS = JSON.parse(form.dataset.offers || '{"1":1900,"2":3300}');
  const DEFAULT_OFFER = Number(Object.keys(OFFERS)[0]);
  const PRODUCT = form.dataset.product || 'باك الملابس الداخلية';
  const MAX_QTY = 10;
  const $ = (id) => document.getElementById(id);
  const wilayaSel = $('wilaya');
  const communeSel = $('commune');
  const deskInput = form.querySelector('input[name=delivery][value=desk]');
  const homeInput = form.querySelector('input[name=delivery][value=home]');
  let wilayas = [];
  let qty = 1;

  const fmt = (n) => `${n} دج`;

  // ---------- Meta Pixel ----------
  const track = (...args) => { if (typeof window.fbq === 'function') window.fbq(...args); };
  fetch('/api/config').then((r) => r.json()).then(({ pixelId }) => {
    if (!pixelId) return;
    /* eslint-disable */
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
    n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
    document,'script','https://connect.facebook.net/en_US/fbevents.js');
    /* eslint-enable */
    window.fbq('init', pixelId);
    window.fbq('track', 'PageView');
    window.fbq('track', 'ViewContent', { content_name: PRODUCT, currency: 'DZD', value: OFFERS[DEFAULT_OFFER] });
  }).catch(() => {});
  const cookie = (k) => (document.cookie.match(new RegExp('(?:^|; )' + k + '=([^;]*)')) || [])[1] || '';
  let checkoutStarted = false;
  form.addEventListener('focusin', () => {
    if (checkoutStarted) return;
    checkoutStarted = true;
    track('track', 'InitiateCheckout', { currency: 'DZD', value: OFFERS[Number(form.offer.value) || DEFAULT_OFFER] });
  });

  // ---------- data ----------
  fetch('/data/wilayas.json')
    .then((r) => r.json())
    .then((data) => {
      wilayas = data;
      const frag = document.createDocumentFragment();
      data.forEach((w) => {
        const o = document.createElement('option');
        o.value = w.code;
        o.textContent = `${w.code} - ${w.name}`;
        frag.appendChild(o);
      });
      wilayaSel.appendChild(frag);
    })
    .catch(() => showMsg('تعذر تحميل قائمة الولايات، أعد تحميل الصفحة'));

  const currentWilaya = () => wilayas.find((w) => w.code === wilayaSel.value);

  wilayaSel.addEventListener('change', () => {
    const w = currentWilaya();
    communeSel.innerHTML = '';
    if (!w) {
      communeSel.disabled = true;
      communeSel.add(new Option('اختر الولاية أولا', ''));
    } else {
      communeSel.disabled = false;
      communeSel.add(new Option('اختر البلدية', ''));
      w.communes.forEach((c) => communeSel.add(new Option(c, c)));
    }
    // Stop desk not available in some wilayas.
    const noDesk = w && w.desk == null;
    deskInput.disabled = !!noDesk;
    if (noDesk && deskInput.checked) homeInput.checked = true;
    clearErr('wilaya');
    update();
  });

  // ---------- totals ----------
  function update() {
    const offer = Number(form.offer.value) || DEFAULT_OFFER;
    const sub = OFFERS[offer] * qty;
    const w = currentWilaya();
    const delivery = form.delivery.value;
    let ship = null;
    if (w) ship = delivery === 'desk' ? w.desk : w.home;

    $('homePrice').textContent = w ? fmt(w.home) : '';
    $('deskPrice').textContent = w ? (w.desk == null ? 'غير متوفر' : fmt(w.desk)) : '';
    $('qtyVal').textContent = qty;
    $('qtyLabel').textContent = qty > 1 ? `× ${qty}` : '';
    $('subtotal').textContent = fmt(sub);
    $('shipping').textContent = ship == null ? 'اختر الولاية' : fmt(ship);
    const total = sub + (ship || 0);
    $('total').textContent = fmt(total);
    $('stickyTotal').textContent = fmt(total);
  }

  form.addEventListener('change', (e) => {
    if (e.target.name === 'size') clearErr('size');
    if (e.target.name === 'commune') clearErr('commune');
    update();
  });
  $('qtyPlus').addEventListener('click', () => { if (qty < MAX_QTY) { qty++; update(); } });
  $('qtyMinus').addEventListener('click', () => { if (qty > 1) { qty--; update(); } });

  // ---------- validation ----------
  const normalizePhone = (raw) => {
    let p = String(raw || '').replace(/[\s\-.()]/g, '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    if (p.startsWith('+213')) p = '0' + p.slice(4);
    else if (p.startsWith('00213')) p = '0' + p.slice(5);
    else if (p.startsWith('213') && p.length === 12) p = '0' + p.slice(3);
    return p;
  };

  function setErr(name, msg) {
    const el = form.querySelector(`.err[data-for="${name}"]`);
    if (el) {
      el.textContent = msg;
      el.closest('.field').classList.add('invalid');
    }
  }
  function clearErr(name) {
    const el = form.querySelector(`.err[data-for="${name}"]`);
    if (el) {
      el.textContent = '';
      el.closest('.field').classList.remove('invalid');
    }
  }

  function validate() {
    const errs = {};
    const name = $('name').value.trim().replace(/\s+/g, ' ');
    if (name.length < 3 || !/^[\p{L}\s'.-]+$/u.test(name)) errs.name = 'الرجاء إدخال الاسم الكامل (حروف فقط)';
    if (!/^0[567]\d{8}$/.test(normalizePhone(form.phone.value))) {
      errs.phone = 'رقم الهاتف غير صحيح: 10 أرقام ويبدأ بـ 05 أو 06 أو 07';
    }
    if (!form.size.value) errs.size = 'اختر المقاس';
    if (!wilayaSel.value) errs.wilaya = 'اختر الولاية';
    else if (!communeSel.value) errs.commune = 'اختر البلدية';
    return errs;
  }

  ['name', 'phone'].forEach((n) => {
    $(n).addEventListener('input', () => clearErr(n));
    $(n).addEventListener('blur', () => {
      const e = validate();
      if ($(n).value && e[n]) setErr(n, e[n]);
    });
  });
  // Phone: digits only (and + for +213).
  form.phone.addEventListener('input', () => {
    const v = form.phone.value.replace(/[^\d+٠-٩ ]/g, '');
    if (v !== form.phone.value) form.phone.value = v;
  });

  function showMsg(m) { $('formMsg').textContent = m || ''; }

  // ---------- submit ----------
  let sending = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    showMsg('');
    ['name', 'phone', 'size', 'wilaya', 'commune', 'delivery'].forEach(clearErr);
    const errs = validate();
    if (Object.keys(errs).length) {
      Object.entries(errs).forEach(([k, v]) => setErr(k, v));
      const first = form.querySelector('.field.invalid');
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const payload = {
      offer: form.offer.value,
      size: form.size.value,
      name: $('name').value.trim(),
      phone: normalizePhone(form.phone.value),
      delivery: form.delivery.value,
      wilaya: wilayaSel.value,
      commune: communeSel.value,
      qty,
      website: form.website.value,
      fbp: cookie('_fbp'),
      fbc: cookie('_fbc'),
      pageUrl: location.href,
    };

    sending = true;
    const btn = $('submitBtn');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'جاري إرسال الطلب...';
    try {
      const res = await fetch('/api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        $('orderId').textContent = data.id;
        $('orderTotal').textContent = fmt(data.total || 0);
        $('thanks').hidden = false;
        form.reset();
        qty = 1;
        wilayaSel.dispatchEvent(new Event('change'));
        if (data.total) {
          // Same eventID as the server-side event, so Meta counts the purchase once.
          track('track', 'Purchase', {
            value: data.total, currency: 'DZD', content_type: 'product',
            content_ids: [`offer-${payload.offer}`], num_items: payload.qty,
          }, { eventID: data.id });
        }
      } else if (data.errors) {
        Object.entries(data.errors).forEach(([k, v]) => setErr(k, v));
        showMsg('تحقق من المعلومات المدخلة');
      } else {
        showMsg(data.message || 'حدث خطأ، حاول مرة أخرى');
      }
    } catch (_) {
      showMsg('تعذر الاتصال، تحقق من الإنترنت وحاول مرة أخرى');
    } finally {
      sending = false;
      btn.disabled = false;
      btn.textContent = label;
    }
  });

  $('closeThanks').addEventListener('click', () => { $('thanks').hidden = true; });

  // Hide the sticky button while the form is on screen.
  const sticky = $('sticky');
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      sticky.classList.toggle('hide', entry.isIntersecting);
    }, { threshold: 0.15 }).observe(form);
  }

  update();
})();
