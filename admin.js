(() => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  let token = "";
  let api = "";
  let orders = [];
  let busy = false;
  let mode = "active";

  const labels = {
    pending_payment: "Ожидает оплаты",
    accepted: "Принят",
    preparing: "Выполняется",
    ready: "Готов"
  };

  const style = document.createElement("style");
  style.textContent = `
    .history-tabs{display:flex;gap:10px;margin:20px 0;flex-wrap:wrap}
    .history-tab{border:1px solid #bca58b;background:#eee3d3;color:#493729;
      padding:12px 20px;border-radius:12px;font-weight:700;cursor:pointer}
    .history-tab.active{background:#63452f;color:#fff}
    .archive-button{background:#78634d!important}
    .archive-time{font-size:12px;color:#8b765f;margin-top:8px}
    .history-empty{padding:28px;text-align:center;color:#8b765f}
  `;
  document.head.appendChild(style);

  const tabs = document.createElement("div");
  tabs.className = "history-tabs";
  tabs.innerHTML = `
    <button class="history-tab active" data-mode="active">Текущие заказы</button>
    <button class="history-tab" data-mode="history">История заказов</button>
  `;
  $(".orders-section").prepend(tabs);

  function setMode(next) {
    mode = next;
    tabs.querySelectorAll("button").forEach(button => {
      button.classList.toggle("active", button.dataset.mode === mode);
    });
    $("#filter").hidden = mode === "history";
    loadOrders();
  }

  function setConnection(text, error = false) {
    const el = $("#connection-status");
    el.textContent = text;
    el.className = error ? "muted error" : "muted";
  }

  async function request(path, options = {}) {
    const response = await fetch(api + path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token,
        ...(options.headers || {})
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Ошибка HTTP ${response.status}`);
    return data;
  }

  function updateStats() {
    for (const status of Object.keys(labels)) {
      const key = status === "pending_payment" ? "pending" : status;
      const element = $("#count-" + key);
      if (element) {
        element.textContent = orders.filter(o => o.status === status).length;
      }
    }
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value.replace(" ", "T") + (value.includes("Z") ? "" : "Z"));
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString("ru-RU");
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
    }[c]));
  }

  function card(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    const ticket = order.ticket
      ? `<div class="ticket">Талон: ${escapeHtml(order.ticket)}</div>` : "";

    const lines = items.map(item =>
      `<div class="item-line"><span>${escapeHtml(item.name)} × ${Number(item.quantity) || 0}</span><strong>${Number(item.sum) || 0} ₽</strong></div>`
    ).join("");

    let action = "";

    if (mode === "active") {
      if (order.status === "pending_payment") {
        action = `<button class="action" data-action="confirm" data-id="${escapeHtml(order.id)}">✓ Оплата проверена · Принять</button>`;
      } else if (order.status === "accepted") {
        action = `<button class="action" data-action="preparing" data-id="${escapeHtml(order.id)}">Начать выполнение →</button>`;
      } else if (order.status === "preparing") {
        action = `<button class="action" data-action="ready" data-id="${escapeHtml(order.id)}">✓ Заказ готов</button>`;
      } else if (order.status === "ready") {
        action = `<button class="action archive-button" data-action="archive" data-id="${escapeHtml(order.id)}">Перенести в историю</button>`;
      }
    }

    return `
      <article class="order-card">
        <div class="order-head">
          <h3>Заказ ${order.ticket ? "№ " + escapeHtml(order.ticket) : ""}</h3>
          <span class="status ${escapeHtml(order.status)}">${labels[order.status] || escapeHtml(order.status)}</span>
        </div>
        <div class="order-meta">
          ${escapeHtml(order.customer_name || "Без имени")} · ${escapeHtml(order.customer_phone || "")}<br>
          Самовывоз: ${escapeHtml(order.pickup_date || "—")} в ${escapeHtml(order.pickup_time || "—")}<br>
          Создан: ${escapeHtml(formatDate(order.created_at))}
        </div>
        <div class="items">${lines || "Состав заказа не указан"}</div>
        <div class="total"><span>Итого</span><span>${Number(order.total_amount) || 0} ₽</span></div>
        ${ticket}
        ${mode === "history" ? `<div class="archive-time">В истории с: ${escapeHtml(formatDate(order.archived_at))}</div>` : ""}
        <div class="actions">${action}</div>
      </article>`;
  }

  function render() {
    updateStats();

    const filter = $("#filter").value;
    const visible = mode === "history"
      ? orders
      : filter === "all" ? orders : orders.filter(o => o.status === filter);

    $("#orders-caption").textContent = mode === "history"
      ? `В истории заказов: ${orders.length}`
      : `Текущих заказов: ${orders.length}`;

    $("#orders").innerHTML = visible.length
      ? visible.map(card).join("")
      : '<div class="history-empty">Заказов в этом разделе пока нет.</div>';
  }

  async function loadOrders() {
    if (!token || busy) return;
    busy = true;
    $("#refresh").disabled = true;

    try {
      const status = mode === "history" ? "history" : "all";
      const data = await request("/api/admin/orders?status=" + status);
      orders = Array.isArray(data.orders) ? data.orders : [];
      render();
      setConnection("Подключено · " + new Date().toLocaleTimeString("ru-RU"));
    } catch (error) {
      setConnection(error.message, true);
    } finally {
      busy = false;
      $("#refresh").disabled = false;
    }
  }

  async function performAction(button) {
    if (button.disabled) return;

    const id = button.dataset.id;
    const action = button.dataset.action;
    if (!id || !action) return;

    if (action === "confirm" &&
        !confirm("Ты проверил поступление денег в банковском приложении и подтверждаешь оплату?")) {
      return;
    }

    if (action === "archive" &&
        !confirm("Перенести готовый заказ в историю? Он исчезнет из текущих заказов.")) {
      return;
    }

    button.disabled = true;

    try {
      if (action === "confirm") {
        await request(`/api/admin/orders/${id}/confirm`, {
          method: "POST",
          body: "{}"
        });
      } else if (action === "archive") {
        await request(`/api/admin/orders/${id}/archive`, {
          method: "POST",
          body: "{}"
        });
      } else {
        await request(`/api/admin/orders/${id}/status`, {
          method: "POST",
          body: JSON.stringify({ status: action })
        });
      }
      await loadOrders();
    } catch (error) {
      alert(error.message);
      button.disabled = false;
    }
  }

  $("#connect").addEventListener("click", async () => {
    api = $("#api-url").value.trim().replace(/\/+$/, "");
    token = $("#admin-token").value;

    if (!/^https?:\/\//i.test(api) || !token) {
      setConnection("Укажи адрес Worker и ключ администратора.", true);
      return;
    }
    await loadOrders();
  });

  $("#refresh").addEventListener("click", loadOrders);
  $("#filter").addEventListener("change", render);

  tabs.addEventListener("click", event => {
    const button = event.target.closest("button[data-mode]");
    if (button) setMode(button.dataset.mode);
  });

  $("#orders").addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (button) performAction(button);
  });

  setInterval(loadOrders, 15000);
})();