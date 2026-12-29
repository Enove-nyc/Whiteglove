(function () {
  var dataEl = document.getElementById("save-data");
  var data = dataEl ? JSON.parse(dataEl.textContent || "{}") : {};
  var copy = data.copy || {};
  var status = document.getElementById("save-status");
  var form = document.getElementById("save-form");
  var tripSel = document.getElementById("save-trip");
  var daySel = document.getElementById("save-day");
  var go = document.getElementById("save-go");
  function say(text) { if (status) status.textContent = text; }
  if (data.bad) { say(copy.bad || "This link cannot be saved."); return; }
  var next = location.pathname + location.search;
  fetch("/api/account/me", { cache: "no-store" }).then(function (r) { return r.json().catch(function () { return null; }); }).then(function (me) {
    if (!me || !me.signedIn) {
      location.href = "/login?next=" + encodeURIComponent(next);
      return null;
    }
    return fetch("/api/account/trips", { cache: "no-store" }).then(function (r) { return r.json(); });
  }).then(function (payload) {
    if (!payload) return;
    var trips = Array.isArray(payload.trips) ? payload.trips : [];
    if (!tripSel || !form) return;
    trips.forEach(function (trip) {
      var opt = document.createElement("option");
      opt.value = trip.id;
      opt.textContent = trip.name || trip.id;
      tripSel.appendChild(opt);
    });
    form.hidden = false;
    function loadDays() {
      if (!daySel) return;
      daySel.innerHTML = "";
      var id = tripSel.value;
      fetch("/api/account/itinerary?trip=" + encodeURIComponent(id), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (body) {
        var itin = body && body.itinerary;
        var start = itin && itin.startDate;
        var end = itin && itin.endDate;
        var days = [];
        if (start && end) {
          var t = Date.parse(start + "T00:00:00Z");
          var last = Date.parse(end + "T00:00:00Z");
          for (var d = t, n = 1; d <= last; d += 86400000, n++) {
            days.push({ n: n, date: new Date(d).toISOString().slice(0, 10) });
          }
        }
        if (!days.length) days.push({ n: 1, date: start || "" });
        days.forEach(function (day) {
          var opt = document.createElement("option");
          opt.value = day.date;
          opt.textContent = (copy.day || "Day") + " " + day.n;
          daySel.appendChild(opt);
        });
        var sample = /sample/i.test((body && body.tripName) || "") || id === "sample";
        if (go) go.disabled = sample;
        if (sample) say(copy.sample || "");
      });
    }
    tripSel.addEventListener("change", loadDays);
    loadDays();
  }).catch(function () {});
  if (go) go.addEventListener("click", function () {
    var id = tripSel && tripSel.value;
    var date = daySel && daySel.value;
    if (!id) return;
    fetch("/api/account/itinerary?trip=" + encodeURIComponent(id), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (body) {
      var itin = body && body.itinerary;
      if (!itin) return;
      if (/sample/i.test(body.tripName || "")) { say(copy.sample || ""); return; }
      var activities = Array.isArray(itin.activities) ? itin.activities.slice() : [];
      activities.push({
        id: "saved-" + Date.now().toString(36),
        name: data.title || "Saved booking",
        date: date || itin.startDate || "",
        href: data.url || undefined,
        notes: data.text || undefined
      });
      itin.activities = activities;
      return fetch("/api/account/itinerary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itinerary: itin, tripId: id })
      }).then(function (r) { return r.json().then(function (saved) {
        say(r.ok && saved && saved.ok ? (copy.saved || "Saved.") : ((saved && saved.error) || "Could not save."));
      }); });
    });
  });
})();
