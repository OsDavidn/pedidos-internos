(() => {
  'use strict';

  const STORAGE_HISTORY = 'pedidos_express_history_v1';
  const STORAGE_SEQ = 'pedidos_express_seq_v1';
  const STORAGE_SELLER = 'pedidos_internos_seller_v1';
  const STORAGE_AUTH = 'pedidos_internos_auth_v1';

  const fmtCOP = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  });

  function formatMoney(value) {
    return fmtCOP.format(Number(value) || 0).replace(/\s/g, '');
  }

  function formatDateTime(isoString) {
    const d = new Date(isoString);
    return d.toLocaleString('es-CO', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function padSeq(num) {
    return `PI-${String(num).padStart(4, '0')}`;
  }

  // Estado en memoria
  let state = {
    selectedRef: null,
    selectedPrice: null,
    cart: [],
    seq: Number(localStorage.getItem(STORAGE_SEQ) || '1'),
    history: loadHistory(),
    lastReceiptBlob: null,
    lastOrderCode: null,
    waStatus: 'disconnected',
    waUser: null,
    waQrDataUrl: null,
    waError: null,
    authToken: localStorage.getItem(STORAGE_AUTH) || ''
  };

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveHistory() {
    localStorage.setItem(STORAGE_HISTORY, JSON.stringify(state.history));
    localStorage.setItem(STORAGE_SEQ, String(state.seq));
  }

  // Referencias DOM
  const els = {
    loginScreen: document.getElementById('loginScreen'),
    loginForm: document.getElementById('loginForm'),
    inputLoginPass: document.getElementById('inputLoginPass'),
    loginError: document.getElementById('loginError'),
    btnLogoutApp: document.getElementById('btnLogoutApp'),

    appShell: document.querySelector('.app-shell'),
    currentOrderCode: document.getElementById('currentOrderCode'),
    historyCount: document.getElementById('historyCount'),
    tabBtns: document.querySelectorAll('.tab-btn'),
    viewNuevo: document.getElementById('viewNuevo'),
    viewHistorial: document.getElementById('viewHistorial'),

    inputVendedor: document.getElementById('inputVendedor'),
    inputCedula: document.getElementById('inputCedula'),
    inputNombre: document.getElementById('inputNombre'),
    selectIndicativo: document.getElementById('selectIndicativo'),
    inputCelular: document.getElementById('inputCelular'),
    inputObservaciones: document.getElementById('inputObservaciones'),

    refCards: document.querySelectorAll('.ref-card'),
    inputCustomRef: document.getElementById('inputCustomRef'),
    priceChips: document.querySelectorAll('.price-chip'),
    inputCustomPrice: document.getElementById('inputCustomPrice'),
    inputQty: document.getElementById('inputQty'),
    btnQtyMinus: document.getElementById('btnQtyMinus'),
    btnQtyPlus: document.getElementById('btnQtyPlus'),
    btnAddItem: document.getElementById('btnAddItem'),

    cartEmpty: document.getElementById('cartEmpty'),
    cartList: document.getElementById('cartList'),
    cartTotal: document.getElementById('cartTotal'),
    btnClearCart: document.getElementById('btnClearCart'),

    btnSendWhatsApp: document.getElementById('btnSendWhatsApp'),
    btnSendWaLabel: document.getElementById('btnSendWaLabel'),
    chkOpenWhatsApp: document.getElementById('chkOpenWhatsApp'),
    selectWaMode: document.getElementById('selectWaMode'),
    btnShareNative: document.getElementById('btnShareNative'),
    btnDownloadPng: document.getElementById('btnDownloadPng'),

    btnWaStatus: document.getElementById('btnWaStatus'),
    waStatusText: document.getElementById('waStatusText'),
    waModal: document.getElementById('waModal'),
    btnCloseWaModal: document.getElementById('btnCloseWaModal'),
    waModalBody: document.getElementById('waModalBody'),

    receiptPreviewCard: document.getElementById('receiptPreviewCard'),
    clipboardStatusMsg: document.getElementById('clipboardStatusMsg'),
    receiptPreviewImg: document.getElementById('receiptPreviewImg'),
    receiptCanvas: document.getElementById('receiptCanvas'),

    searchHistory: document.getElementById('searchHistory'),
    btnExportCsv: document.getElementById('btnExportCsv'),
    historyEmpty: document.getElementById('historyEmpty'),
    historyTableWrap: document.getElementById('historyTableWrap'),
    historyList: document.getElementById('historyList'),

    toast: document.getElementById('toast')
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3200);
  }

  // Recordar último vendedor en este equipo
  if (els.inputVendedor) {
    els.inputVendedor.value = localStorage.getItem(STORAGE_SELLER) || '';
    els.inputVendedor.addEventListener('input', () => {
      localStorage.setItem(STORAGE_SELLER, els.inputVendedor.value.trim());
    });
  }

  // Registro Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Navegación por pestañas
  els.tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      els.tabBtns.forEach((b) => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-selected', String(b === btn));
      });
      els.viewNuevo.classList.toggle('active', target === 'nuevo');
      els.viewHistorial.classList.toggle('active', target === 'historial');
      if (els.appShell) els.appShell.classList.toggle('wide-mode', target === 'historial');
      if (target === 'historial') renderHistory();
    });
  });

  // Selección de Referencia rápida
  els.refCards.forEach((card) => {
    card.addEventListener('click', () => {
      state.selectedRef = card.dataset.ref;
      els.inputCustomRef.value = '';
      els.refCards.forEach((c) => c.classList.toggle('selected', c === card));
    });
  });

  // Referencia digitada manualmente
  els.inputCustomRef.addEventListener('input', () => {
    const val = els.inputCustomRef.value.trim();
    if (val) {
      state.selectedRef = val;
      els.refCards.forEach((c) => c.classList.remove('selected'));
    } else {
      state.selectedRef = null;
    }
  });

  // Selección de Precio Rápido
  els.priceChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      state.selectedPrice = Number(chip.dataset.price);
      els.inputCustomPrice.value = '';
      els.priceChips.forEach((c) => c.classList.toggle('selected', c === chip));
    });
  });

  // Precio digitado manualmente
  els.inputCustomPrice.addEventListener('input', () => {
    const val = Number(els.inputCustomPrice.value);
    if (val > 0) {
      state.selectedPrice = val;
      els.priceChips.forEach((c) => c.classList.remove('selected'));
    } else {
      state.selectedPrice = null;
    }
  });

  // Control de cantidad
  els.btnQtyMinus.addEventListener('click', () => {
    const cur = Math.max(1, Number(els.inputQty.value) || 1);
    if (cur > 1) els.inputQty.value = cur - 1;
  });

  els.btnQtyPlus.addEventListener('click', () => {
    const cur = Math.max(1, Number(els.inputQty.value) || 1);
    els.inputQty.value = cur + 1;
  });

  // Agregar al carrito
  els.btnAddItem.addEventListener('click', () => {
    const customRef = els.inputCustomRef.value.trim();
    const refName = customRef || state.selectedRef;

    if (!refName) {
      showToast('Selecciona una referencia o escribe otra.');
      return;
    }

    const customVal = Number(els.inputCustomPrice.value);
    const unitPrice = customVal > 0 ? customVal : state.selectedPrice;

    if (!unitPrice || unitPrice <= 0) {
      showToast('Selecciona un precio de la lista o digita un valor.');
      return;
    }

    const qty = Math.max(1, parseInt(els.inputQty.value, 10) || 1);

    const existing = state.cart.find(
      (item) => item.ref.toLowerCase() === refName.toLowerCase() && item.unitPrice === unitPrice
    );

    if (existing) {
      existing.qty += qty;
    } else {
      state.cart.push({
        id: Date.now() + Math.random(),
        ref: refName,
        unitPrice,
        qty
      });
    }

    // Reset completo de selección para elegir el siguiente artículo
    els.inputQty.value = 1;
    els.inputCustomPrice.value = '';
    els.inputCustomRef.value = '';
    state.selectedPrice = null;
    state.selectedRef = null;
    els.priceChips.forEach((c) => c.classList.remove('selected'));
    els.refCards.forEach((c) => c.classList.remove('selected'));

    renderCart();
    showToast(`Agregado: ${qty}x ${refName}`);
  });

  // Limpiar carrito
  els.btnClearCart.addEventListener('click', () => {
    state.cart = [];
    renderCart();
  });

  function getCartTotal() {
    return state.cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
  }

  function renderCart() {
    els.cartList.innerHTML = '';
    const hasItems = state.cart.length > 0;
    els.cartEmpty.hidden = hasItems;
    els.btnClearCart.hidden = !hasItems;

    state.cart.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'cart-item';
      li.innerHTML = `
        <div class="cart-item-info">
          <strong>${item.ref}</strong>
          <span>${item.qty} x ${formatMoney(item.unitPrice)}</span>
        </div>
        <div class="cart-item-right">
          <span class="cart-item-subtotal">${formatMoney(item.unitPrice * item.qty)}</span>
          <button type="button" class="btn-remove-item" aria-label="Quitar ítem">×</button>
        </div>
      `;
      li.querySelector('.btn-remove-item').addEventListener('click', () => {
        state.cart = state.cart.filter((i) => i.id !== item.id);
        renderCart();
      });
      els.cartList.appendChild(li);
    });

    els.cartTotal.textContent = formatMoney(getCartTotal());
  }

  function getSelectedFormaPago() {
    const checked = document.querySelector('input[name="formaPago"]:checked');
    return checked ? checked.value : 'Contado';
  }

  function validateOrderForm() {
    const vendedor = els.inputVendedor ? els.inputVendedor.value.trim() : '';
    const cedula = els.inputCedula.value.trim().replace(/\D/g, '');
    const nombre = els.inputNombre.value.trim();
    const indicativo = els.selectIndicativo.value;
    const celular = els.inputCelular.value.trim().replace(/\D/g, '');
    const formaPago = getSelectedFormaPago();
    const observaciones = els.inputObservaciones.value.trim();

    if (!vendedor || vendedor.length < 2) {
      showToast('Ingresa el nombre del vendedor.');
      if (els.inputVendedor) els.inputVendedor.focus();
      return null;
    }
    if (!cedula || cedula.length < 5) {
      showToast('Ingresa un número de cédula válido.');
      els.inputCedula.focus();
      return null;
    }
    if (!nombre || nombre.length < 2) {
      showToast('Ingresa el nombre del cliente.');
      els.inputNombre.focus();
      return null;
    }
    if (!celular || celular.length < 7) {
      showToast('Ingresa el número celular del cliente para WhatsApp.');
      els.inputCelular.focus();
      return null;
    }
    if (state.cart.length === 0) {
      showToast('Agrega al menos una referencia al pedido.');
      return null;
    }

    localStorage.setItem(STORAGE_SELLER, vendedor);

    return {
      code: padSeq(state.seq),
      createdAt: new Date().toISOString(),
      vendedor,
      cedula,
      nombre,
      indicativo,
      celular,
      formaPago,
      observaciones,
      status: 'Activo',
      items: state.cart.map((i) => ({ ...i })),
      total: getCartTotal()
    };
  }

  function buildWhatsAppText(order) {
    const lines = order.items
      .map(
        (i) =>
          `• ${i.qty}x ${i.ref} (${formatMoney(i.unitPrice)}) = ${formatMoney(
            i.unitPrice * i.qty
          )}`
      )
      .join('\n');

    const parts = [
      `*COMPROBANTE DE PEDIDO ${order.code}*`,
      `Fecha: ${formatDateTime(order.createdAt)}`,
      `Cliente: ${order.nombre}`,
      `Cédula: ${order.cedula}`,
      `Celular: +${order.indicativo} ${order.celular}`,
      `Forma de pago: *${order.formaPago || 'Contado'}*`,
      ``,
      `*Detalle del Pedido:*`,
      lines
    ];

    if (order.observaciones) {
      parts.push(``, `*Observaciones:* ${order.observaciones}`);
    }

    parts.push(``, `*TOTAL: ${formatMoney(order.total)}*`, `¡Gracias por tu pedido!`);
    return parts.join('\n');
  }

  function wrapTextLines(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let current = '';
    words.forEach((word) => {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    });
    if (current) lines.push(current);
    return lines;
  }

  // Dibuja el comprobante en Canvas y retorna { blob, dataUrl }
  async function renderReceiptPNG(order) {
    const canvas = els.receiptCanvas;
    const ctx = canvas.getContext('2d');

    const width = 720;
    const baseHeaderH = 210;
    const clientBoxH = 195;
    const itemRowH = 56;
    const itemsH = order.items.length * itemRowH + 64;

    ctx.font = '600 19px "Plus Jakarta Sans", Arial, sans-serif';
    const obsLines = order.observaciones
      ? wrapTextLines(ctx, order.observaciones, width - 112)
      : [];
    const obsBoxH = obsLines.length > 0 ? obsLines.length * 26 + 64 : 0;

    const footerH = 170;
    const height = baseHeaderH + clientBoxH + itemsH + obsBoxH + footerH;

    canvas.width = width;
    canvas.height = height;

    // Fondo general
    ctx.fillStyle = '#F3F4FA';
    ctx.fillRect(0, 0, width, height);

    // Header degradado naranja-coral
    const grad = ctx.createLinearGradient(0, 0, width, baseHeaderH);
    grad.addColorStop(0, '#FF9A3C');
    grad.addColorStop(0.6, '#FF5733');
    grad.addColorStop(1, '#F4435C');
    ctx.fillStyle = grad;
    roundRect(ctx, 0, 0, width, baseHeaderH, { tl: 0, tr: 0, bl: 36, br: 36 });
    ctx.fill();

    // Título header
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 34px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('COMPROBANTE DE PEDIDO', 40, 74);

    ctx.font = '600 22px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(`Fecha: ${formatDateTime(order.createdAt)}`, 40, 114);

    // Píldora código pedido
    ctx.fillStyle = '#6C1CD2';
    roundRect(ctx, 40, 136, 178, 46, 23);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 22px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(order.code, 68, 167);

    // Píldora forma de pago en header
    const payLabel = (order.formaPago || 'Contado').toUpperCase();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, 232, 136, 170, 46, 23);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 19px "Plus Jakarta Sans", Arial, sans-serif';
    const payW = ctx.measureText(payLabel).width;
    ctx.fillText(payLabel, 232 + (170 - payW) / 2, 166);

    // Tarjeta Cliente
    const cardY = baseHeaderH + 24;
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, 32, cardY, width - 64, clientBoxH - 20, 22);
    ctx.fill();

    ctx.fillStyle = '#6C1CD2';
    ctx.font = '800 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('DATOS DEL CLIENTE', 56, cardY + 38);

    ctx.fillStyle = '#1F1D2B';
    ctx.font = '700 23px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(order.nombre, 56, cardY + 76);

    ctx.fillStyle = '#6E6D7A';
    ctx.font = '600 20px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(`Cédula: ${order.cedula}   •   Cel: +${order.indicativo} ${order.celular}`, 56, cardY + 114);
    ctx.fillText(`Forma de pago: ${order.formaPago || 'Contado'}`, 56, cardY + 148);

    // Tarjeta Ítems
    const itemsY = cardY + clientBoxH;
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, 32, itemsY, width - 64, itemsH - 16, 22);
    ctx.fill();

    ctx.fillStyle = '#6C1CD2';
    ctx.font = '800 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('DETALLE DEL PEDIDO', 56, itemsY + 38);

    let y = itemsY + 80;
    order.items.forEach((item, idx) => {
      ctx.fillStyle = '#1F1D2B';
      ctx.font = '700 21px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText(`${item.qty}x ${item.ref}`, 56, y);

      ctx.fillStyle = '#6E6D7A';
      ctx.font = '600 17px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText(`Valor unitario: ${formatMoney(item.unitPrice)}`, 56, y + 24);

      const subText = formatMoney(item.unitPrice * item.qty);
      ctx.fillStyle = '#6C1CD2';
      ctx.font = '800 22px "Plus Jakarta Sans", Arial, sans-serif';
      const tw = ctx.measureText(subText).width;
      ctx.fillText(subText, width - 56 - tw, y + 8);

      if (idx < order.items.length - 1) {
        ctx.strokeStyle = '#ECEEF5';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(56, y + 38);
        ctx.lineTo(width - 56, y + 38);
        ctx.stroke();
      }
      y += itemRowH;
    });

    // Tarjeta Observaciones (si existen)
    let nextY = itemsY + itemsH;
    if (obsLines.length > 0) {
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, 32, nextY, width - 64, obsBoxH - 16, 22);
      ctx.fill();

      ctx.fillStyle = '#6C1CD2';
      ctx.font = '800 17px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText('OBSERVACIONES', 56, nextY + 34);

      ctx.fillStyle = '#1F1D2B';
      ctx.font = '600 19px "Plus Jakarta Sans", Arial, sans-serif';
      obsLines.forEach((line, i) => {
        ctx.fillText(line, 56, nextY + 64 + i * 26);
      });
      nextY += obsBoxH;
    }

    // Banner Total
    const totalY = nextY + 8;
    const totalGrad = ctx.createLinearGradient(32, totalY, width - 32, totalY + 84);
    totalGrad.addColorStop(0, '#FF9A3C');
    totalGrad.addColorStop(1, '#F4435C');
    ctx.fillStyle = totalGrad;
    roundRect(ctx, 32, totalY, width - 64, 84, 22);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('TOTAL A PAGAR', 58, totalY + 50);

    const totalText = formatMoney(order.total);
    ctx.font = '800 34px "Plus Jakarta Sans", Arial, sans-serif';
    const totalW = ctx.measureText(totalText).width;
    ctx.fillText(totalText, width - 58 - totalW, totalY + 54);

    // Sello ANULADO si aplica
    if (order.status === 'Anulado') {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.rotate(-0.35);
      ctx.fillStyle = 'rgba(201, 42, 66, 0.16)';
      roundRect(ctx, -210, -56, 420, 112, 20);
      ctx.fill();
      ctx.strokeStyle = 'rgba(201, 42, 66, 0.85)';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.fillStyle = 'rgba(201, 42, 66, 0.9)';
      ctx.font = '800 58px "Plus Jakarta Sans", Arial, sans-serif';
      const cancelTxt = 'ANULADO';
      const cw = ctx.measureText(cancelTxt).width;
      ctx.fillText(cancelTxt, -cw / 2, 20);
      ctx.restore();
    }

    // Pie
    ctx.fillStyle = '#6E6D7A';
    ctx.font = '600 18px "Plus Jakarta Sans", Arial, sans-serif';
    const thanks = '¡Gracias por su compra! — Pedidos Internos';
    const thanksW = ctx.measureText(thanks).width;
    ctx.fillText(thanks, (width - thanksW) / 2, totalY + 128);

    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return { blob, dataUrl };
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad =
      typeof r === 'number' ? { tl: r, tr: r, br: r, bl: r } : r;
    ctx.beginPath();
    ctx.moveTo(x + rad.tl, y);
    ctx.lineTo(x + w - rad.tr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad.tr);
    ctx.lineTo(x + w, y + h - rad.br);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad.br, y + h);
    ctx.lineTo(x + rad.bl, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad.bl);
    ctx.lineTo(x, y + rad.tl);
    ctx.quadraticCurveTo(x, y, x + rad.tl, y);
    ctx.closePath();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyImageToClipboard(blob) {
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  function showReceiptPreview(dataUrl, blob, code, statusText) {
    state.lastReceiptBlob = blob;
    state.lastOrderCode = code;
    els.receiptPreviewImg.src = dataUrl;
    els.clipboardStatusMsg.textContent = statusText;
    els.receiptPreviewCard.hidden = false;
  }

  function commitOrderToHistory(order) {
    state.history.unshift(order);
    state.seq += 1;
    saveHistory();
    updateHeaderCounters();

    // Limpiar formulario para el siguiente pedido
    state.cart = [];
    state.selectedRef = null;
    state.selectedPrice = null;
    els.refCards.forEach((c) => c.classList.remove('selected'));
    els.priceChips.forEach((c) => c.classList.remove('selected'));
    els.inputCedula.value = '';
    els.inputNombre.value = '';
    els.inputCelular.value = '';
    els.inputObservaciones.value = '';
    const contadoRadio = document.querySelector('input[name="formaPago"][value="Contado"]');
    if (contadoRadio) contadoRadio.checked = true;
    els.inputCustomPrice.value = '';
    els.inputCustomRef.value = '';
    els.inputQty.value = 1;
    renderCart();
  }

  function openWhatsAppChat(order) {
    const waText = encodeURIComponent(buildWhatsAppText(order));
    const phone = `${order.indicativo}${order.celular}`;
    const mode = els.selectWaMode ? els.selectWaMode.value : 'desktop';

    if (mode === 'web') {
      // Reutiliza siempre la misma pestaña de WhatsApp Web sin pasar por api.whatsapp.com
      window.open(
        `https://web.whatsapp.com/send?phone=${phone}&text=${waText}`,
        'wa_web_tab'
      );
    } else {
      // Abre directo la app de WhatsApp instalada sin crear pestañas nuevas
      const a = document.createElement('a');
      a.href = `whatsapp://send?phone=${phone}&text=${waText}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }

  // --- Autenticación de acceso ---
  let waPollTimer = null;

  function unlockApp() {
    els.loginScreen.hidden = true;
    els.appShell.hidden = false;
    fetchWaStatus();
    if (!waPollTimer) {
      waPollTimer = setInterval(fetchWaStatus, 3500);
    }
  }

  function lockApp() {
    state.authToken = '';
    localStorage.removeItem(STORAGE_AUTH);
    if (waPollTimer) {
      clearInterval(waPollTimer);
      waPollTimer = null;
    }
    els.appShell.hidden = true;
    els.loginScreen.hidden = false;
    els.inputLoginPass.value = '';
    els.inputLoginPass.focus();
  }

  async function initAuth() {
    if (state.authToken) {
      try {
        const res = await fetch('/api/auth/check', {
          headers: { 'x-auth-token': state.authToken }
        });
        if (res.ok) {
          unlockApp();
          return;
        }
      } catch {
        unlockApp();
        return;
      }
    }
    lockApp();
  }

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginError.hidden = true;
    const password = els.inputLoginPass.value.trim();
    if (!password) return;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      const json = await res.json();
      if (res.ok && json.ok && json.token) {
        state.authToken = json.token;
        localStorage.setItem(STORAGE_AUTH, json.token);
        unlockApp();
        return;
      }
      els.loginError.hidden = false;
    } catch {
      els.loginError.textContent = 'No se pudo conectar con el servidor.';
      els.loginError.hidden = false;
    }
  });

  if (els.btnLogoutApp) {
    els.btnLogoutApp.addEventListener('click', lockApp);
  }

  // --- Integración WhatsApp Automático (Node.js + QR) ---
  async function fetchWaStatus() {
    if (!state.authToken) return;
    try {
      const res = await fetch('/api/whatsapp/status', {
        headers: { 'x-auth-token': state.authToken }
      });
      if (res.status === 401) {
        lockApp();
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      state.waStatus = data.status || 'disconnected';
      state.waUser = data.user || null;
      state.waQrDataUrl = data.qrDataUrl || null;
      state.waError = data.error || null;
      updateWaUI();
    } catch {
      // Servidor Node.js no disponible (modo estático)
    }
  }

  function updateWaUI() {
    const isConn = state.waStatus === 'connected';
    els.btnWaStatus.classList.toggle('is-connected', isConn);
    els.btnWaStatus.classList.toggle('is-offline', !isConn);

    if (isConn) {
      els.waStatusText.textContent = 'WhatsApp Conectado';
      els.btnSendWaLabel.textContent = 'Enviar Imagen Automáticamente';
    } else if (state.waStatus === 'qr') {
      els.waStatusText.textContent = 'Escanear QR';
      els.btnSendWaLabel.textContent = 'Enviar Imagen por WhatsApp';
    } else {
      els.waStatusText.textContent = 'Vincular WhatsApp';
      els.btnSendWaLabel.textContent = 'Guardar y Copiar Imagen (Ctrl+V)';
    }

    if (!els.waModal.hidden) {
      renderWaModalBody();
    }
  }

  function renderWaModalBody() {
    if (state.waStatus === 'connected') {
      const userName = state.waUser?.name || state.waUser?.id || 'Dispositivo vinculado';
      els.waModalBody.innerHTML = `
        <div class="wa-connected-box">
          ✅ WhatsApp conectado (${userName})
        </div>
        <p style="margin-bottom:14px;">Los pedidos se enviarán automáticamente como imagen PNG al número celular del cliente.</p>
        <button type="button" id="btnWaLogout" class="btn btn-outline-orange btn-sm">Cerrar sesión de WhatsApp</button>
      `;
      const logoutBtn = document.getElementById('btnWaLogout');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
          logoutBtn.disabled = true;
          logoutBtn.textContent = 'Cerrando sesión...';
          await fetch('/api/whatsapp/logout', {
            method: 'POST',
            headers: { 'x-auth-token': state.authToken }
          });
          setTimeout(fetchWaStatus, 1000);
        });
      }
      return;
    }

    if (state.waStatus === 'qr' && state.waQrDataUrl) {
      els.waModalBody.innerHTML = `
        <p>Abre WhatsApp en tu celular → <strong>Dispositivos vinculados</strong> → <strong>Vincular un dispositivo</strong> y escanea este código:</p>
        <div class="qr-box">
          <img src="${state.waQrDataUrl}" alt="Código QR de WhatsApp" />
        </div>
        <p style="font-size:0.78rem;">El código se actualiza automáticamente si expira.</p>
      `;
      return;
    }

    const errHtml = state.waError
      ? `<p style="color:#C92A42;margin-top:8px;font-size:0.8rem;">Detalle: ${state.waError}</p>`
      : '';

    els.waModalBody.innerHTML = `
      <p>Conectando con el servicio de WhatsApp... Espera unos segundos para generar el código QR.</p>
      ${errHtml}
    `;
  }

  els.btnWaStatus.addEventListener('click', () => {
    els.waModal.hidden = false;
    renderWaModalBody();
    fetchWaStatus();
  });

  els.btnCloseWaModal.addEventListener('click', () => {
    els.waModal.hidden = true;
  });

  els.waModal.addEventListener('click', (e) => {
    if (e.target === els.waModal) els.waModal.hidden = true;
  });

  async function sendImageViaServer(order, dataUrl) {
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-auth-token': state.authToken
      },
      body: JSON.stringify({
        phone: `${order.indicativo}${order.celular}`,
        imageBase64: dataUrl,
        caption: buildWhatsAppText(order)
      })
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json.error || 'No se pudo enviar por WhatsApp');
    }
    return json;
  }

  initAuth();

  // Acción principal: Enviar automático (si vinculado) o Copiar/Abrir
  els.btnSendWhatsApp.addEventListener('click', async () => {
    const order = validateOrderForm();
    if (!order) return;

    const { blob, dataUrl } = await renderReceiptPNG(order);

    // Modo 100% automático si WhatsApp está vinculado por QR
    if (state.waStatus === 'connected') {
      els.btnSendWhatsApp.disabled = true;
      els.btnSendWaLabel.textContent = 'Enviando imagen...';
      try {
        const sendRes = await sendImageViaServer(order, dataUrl);
        if (sendRes.fallbackTextOnly) {
          downloadBlob(blob, `${order.code}.png`);
          showReceiptPreview(
            dataUrl,
            blob,
            order.code,
            `⚠️ Se envió el resumen en texto a +${order.indicativo} ${order.celular}, pero WhatsApp rechazó la imagen (${sendRes.warning}). Se descargó ${order.code}.png como respaldo.`
          );
          commitOrderToHistory(order);
          showToast(`Pedido ${order.code} guardado y texto enviado`);
        } else {
          showReceiptPreview(
            dataUrl,
            blob,
            order.code,
            `✅ ¡Imagen ${order.code} enviada automáticamente al WhatsApp +${order.indicativo} ${order.celular}!`
          );
          commitOrderToHistory(order);
          showToast(`¡Comprobante ${order.code} enviado automáticamente!`);
        }
      } catch (err) {
        const copied = await copyImageToClipboard(blob);
        if (!copied) downloadBlob(blob, `${order.code}.png`);
        showReceiptPreview(
          dataUrl,
          blob,
          order.code,
          `⚠️ Pedido ${order.code} guardado en Historial, pero falló el envío automático (${err.message}). La imagen quedó ${copied ? 'copiada (Ctrl+V)' : 'descargada'} para enviarla manualmente.`
        );
        commitOrderToHistory(order);
        showToast(`Pedido guardado, pero falló WhatsApp: ${err.message}`);
      } finally {
        els.btnSendWhatsApp.disabled = false;
        updateWaUI();
      }
      return;
    }

    // Si hay QR disponible pero no ha escaneado, ofrecer vincular o continuar manual
    const copied = await copyImageToClipboard(blob);
    if (!copied) {
      downloadBlob(blob, `${order.code}.png`);
    }

    const shouldOpenWa = els.chkOpenWhatsApp && els.chkOpenWhatsApp.checked;

    const statusText = copied
      ? `¡Imagen ${order.code} copiada! (Para envío 100% automático sin Ctrl+V, haz clic arriba en "Escanear QR").`
      : `Imagen ${order.code}.png descargada. Adjúntala en WhatsApp o vincula el QR arriba para envío automático.`;

    showReceiptPreview(dataUrl, blob, order.code, statusText);
    commitOrderToHistory(order);

    if (shouldOpenWa) {
      openWhatsAppChat(order);
    }

    showToast(
      copied
        ? '¡Imagen copiada! Pégala en WhatsApp con Ctrl + V'
        : 'Comprobante PNG descargado'
    );
  });

  // Compartir nativo (ideal en celulares)
  els.btnShareNative.addEventListener('click', async () => {
    let blob = state.lastReceiptBlob;
    let code = state.lastOrderCode;
    let orderForShare = null;

    if (state.cart.length > 0 && els.inputCedula.value.trim() && els.inputNombre.value.trim() && els.inputCelular.value.trim()) {
      orderForShare = validateOrderForm();
      if (!orderForShare) return;
      const res = await renderReceiptPNG(orderForShare);
      blob = res.blob;
      code = orderForShare.code;
      showReceiptPreview(res.dataUrl, blob, code, `Comprobante ${code} listo para compartir.`);
    }

    if (!blob) {
      showToast('Primero agrega un pedido o genera un comprobante.');
      return;
    }

    const file = new File([blob], `${code}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Comprobante ${code}`,
          text: orderForShare ? buildWhatsAppText(orderForShare) : `Comprobante de pedido ${code}`
        });
        if (orderForShare) commitOrderToHistory(orderForShare);
        return;
      } catch {
        // Usuario canceló o falló
      }
    }

    downloadBlob(blob, `${code}.png`);
    showToast('Tu navegador no soporta compartir directo; imagen descargada.');
  });

  // Descargar PNG directo
  els.btnDownloadPng.addEventListener('click', async () => {
    if (state.cart.length > 0) {
      const order = validateOrderForm();
      if (!order) return;
      const { blob, dataUrl } = await renderReceiptPNG(order);
      showReceiptPreview(dataUrl, blob, order.code, `Imagen ${order.code}.png descargada.`);
      downloadBlob(blob, `${order.code}.png`);
      showToast(`Descargado ${order.code}.png`);
      return;
    }

    if (state.lastReceiptBlob && state.lastOrderCode) {
      downloadBlob(state.lastReceiptBlob, `${state.lastOrderCode}.png`);
      showToast(`Descargado ${state.lastOrderCode}.png`);
      return;
    }

    showToast('Agrega artículos al pedido para generar la imagen.');
  });

  // Historial y búsqueda
  els.searchHistory.addEventListener('input', renderHistory);

  function renderHistory() {
    const q = els.searchHistory.value.trim().toLowerCase();
    const filtered = state.history.filter(
      (o) =>
        o.code.toLowerCase().includes(q) ||
        (o.vendedor || '').toLowerCase().includes(q) ||
        o.nombre.toLowerCase().includes(q) ||
        o.cedula.includes(q) ||
        o.celular.includes(q) ||
        o.items.some((i) => i.ref.toLowerCase().includes(q))
    );

    els.historyList.innerHTML = '';
    const hasRows = filtered.length > 0;
    els.historyEmpty.hidden = hasRows;
    if (els.historyTableWrap) els.historyTableWrap.hidden = !hasRows;

    filtered.forEach((order) => {
      const isCancelled = order.status === 'Anulado';
      const items = order.items && order.items.length > 0 ? order.items : [{ ref: '-', qty: 0, unitPrice: 0 }];

      items.forEach((item) => {
        const tr = document.createElement('tr');
        if (isCancelled) tr.className = 'is-cancelled';

        const statusBadge = isCancelled
          ? '<span class="history-status-cancelled">ANULADO</span>'
          : '<span class="excel-status-ok">Activo</span>';

        const sub = item.unitPrice * item.qty;

        tr.innerHTML = `
          <td><span class="history-code">${order.code}</span></td>
          <td>${order.vendedor || '—'}</td>
          <td>${formatDateTime(order.createdAt)}</td>
          <td>${statusBadge}</td>
          <td><span class="history-pay-badge">${order.formaPago || 'Contado'}</span></td>
          <td>${order.cedula}</td>
          <td>${order.nombre}</td>
          <td>+${order.indicativo} ${order.celular}</td>
          <td><strong>${item.ref}</strong></td>
          <td class="num">${item.qty}</td>
          <td class="num">${formatMoney(item.unitPrice)}</td>
          <td class="num">${formatMoney(sub)}</td>
          <td class="num"><strong>${formatMoney(order.total)}</strong></td>
          <td class="excel-obs-cell" title="${(order.observaciones || '').replace(/"/g, '&quot;')}">${order.observaciones || '—'}</td>
          <td>
            <div class="excel-actions">
              <button type="button" class="btn-mini btn-mini-img">PNG</button>
              ${
                isCancelled
                  ? ''
                  : '<button type="button" class="btn-mini btn-mini-wa">WhatsApp</button><button type="button" class="btn-mini btn-mini-cancel">Anular</button>'
              }
            </div>
          </td>
        `;

        tr.querySelector('.btn-mini-img').addEventListener('click', async () => {
          const { blob } = await renderReceiptPNG(order);
          downloadBlob(blob, `${order.code}.png`);
          showToast(`Descargado ${order.code}.png`);
        });

        const waBtn = tr.querySelector('.btn-mini-wa');
        if (waBtn) {
          waBtn.addEventListener('click', async () => {
            const { blob, dataUrl } = await renderReceiptPNG(order);
            if (state.waStatus === 'connected') {
              waBtn.disabled = true;
              waBtn.textContent = '...';
              try {
                await sendImageViaServer(order, dataUrl);
                showToast(`¡${order.code} reenviado automáticamente!`);
              } catch (err) {
                showToast(err.message);
              } finally {
                waBtn.disabled = false;
                waBtn.textContent = 'WhatsApp';
              }
              return;
            }
            const copied = await copyImageToClipboard(blob);
            if (!copied) downloadBlob(blob, `${order.code}.png`);
            if (els.chkOpenWhatsApp && els.chkOpenWhatsApp.checked) {
              openWhatsAppChat(order);
            }
            showToast(copied ? 'Imagen copiada (Ctrl+V en WhatsApp)' : 'PNG descargado');
          });
        }

        const cancelBtn = tr.querySelector('.btn-mini-cancel');
        if (cancelBtn) {
          cancelBtn.addEventListener('click', () => {
            if (!window.confirm(`¿Seguro que deseas anular el pedido ${order.code}?`)) {
              return;
            }
            order.status = 'Anulado';
            order.cancelledAt = new Date().toISOString();
            saveHistory();
            renderHistory();
            showToast(`Pedido ${order.code} anulado.`);
          });
        }

        els.historyList.appendChild(tr);
      });
    });
  }

  // Exportar CSV para Excel (1 fila por artículo comprado)
  els.btnExportCsv.addEventListener('click', () => {
    if (state.history.length === 0) {
      showToast('No hay pedidos en el historial para exportar.');
      return;
    }

    const headers = [
      'Consecutivo',
      'Vendedor',
      'Fecha',
      'Estado',
      'Forma_Pago',
      'Cedula',
      'Nombre',
      'Celular',
      'Referencia',
      'Cantidad',
      'Valor_Unitario',
      'Subtotal',
      'Total_Pedido',
      'Observaciones'
    ];

    const rows = [];
    state.history.forEach((o) => {
      const items = o.items && o.items.length > 0 ? o.items : [{ ref: '', qty: 0, unitPrice: 0 }];
      items.forEach((i) => {
        rows.push(
          [
            o.code,
            `"${(o.vendedor || '').replace(/"/g, '""')}"`,
            formatDateTime(o.createdAt),
            o.status || 'Activo',
            o.formaPago || 'Contado',
            o.cedula,
            `"${o.nombre.replace(/"/g, '""')}"`,
            `+${o.indicativo}${o.celular}`,
            `"${(i.ref || '').replace(/"/g, '""')}"`,
            i.qty,
            i.unitPrice,
            i.qty * i.unitPrice,
            o.total,
            `"${(o.observaciones || '').replace(/"/g, '""')}"`
          ].join(';')
        );
      });
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `pedidos_${new Date().toISOString().slice(0, 10)}.csv`);
    showToast('Historial exportado a Excel (.csv)');
  });

  function updateHeaderCounters() {
    els.currentOrderCode.textContent = padSeq(state.seq);
    els.historyCount.textContent = String(state.history.length);
  }

  // Inicializar vista
  updateHeaderCounters();
  renderCart();
})();
