// Fake demo data for the KDS prototype. Everything here is invented.
// Names are placeholders, not real people. Cafe names other than
// "Marketplace Borregas" (taken from the Figma example) are placeholders.
(function () {
  const MIN = 60000;

  const MENU = [
    'Dark Roast Coffee', 'Breakfast Burrito', 'Greek Yogurt Parfait', 'Avocado Toast',
    'Chicken Grain Bowl', 'Tofu Banh Mi', 'Caesar Salad', 'Margherita Flatbread',
    'Miso Salmon', 'Lentil Soup', 'Cold Brew', 'Fruit Cup', 'Chocolate Chip Cookie',
    'Veggie Wrap', 'Matcha Latte', 'Shakshuka', 'Poke Bowl', 'Oat Milk Latte',
  ];
  const PEOPLE = [
    'Dev P.', 'Sofia R.', 'Kenji T.', 'Amara O.', 'Lucas B.', 'Priya S.', 'Noah K.',
    'Elena V.', 'Omar H.', 'Grace W.', 'Mateo G.', 'Hana Y.', 'Ben C.', 'Zara N.',
    'Leo F.', 'Ines M.', 'Ravi D.', 'Chloe A.', 'Sam J.', 'Tomas E.', 'Aisha Q.',
  ];
  const CAFES = ['Marketplace Borregas', 'Cafe North (placeholder)', 'Cafe Plaza (placeholder)'];
  const STATIONS = ['Station A', 'Station B', 'Station C'];
  const NOTES = [
    'No cutlery requested', 'Extra napkins please', 'Nut allergy in group, keep separate',
    'Leave dressing on the side', 'Pickup by assistant',
  ];

  // Small seeded PRNG so the demo looks the same on every reload.
  let s = 42;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

  function makeItems(members) {
    const items = [];
    members.forEach((m) => {
      const n = int(1, 3);
      const names = new Set();
      while (names.size < n) names.add(pick(MENU));
      names.forEach((name) => items.push({ name, qty: rnd() < 0.15 ? 2 : 1, member: m }));
    });
    return items;
  }

  let lastHosts = [];
  function makeOrder(now, id, o = {}) {
    let host = o.host;
    while (!host || (!o.host && lastHosts.includes(host))) host = pick(PEOPLE);
    lastHosts = [host, ...lastHosts].slice(0, 12);
    const groupSize = o.groupSize != null ? o.groupSize : rnd() < 0.45 ? int(1, 5) : 0;
    const group = o.group || PEOPLE.filter((p) => p !== host).sort(() => rnd() - 0.5).slice(0, groupSize);
    const members = [host, ...group];
    const placedAt = new Date(now - (o.placedAgo || 0) * MIN);
    const order = {
      id,
      host,
      group,
      cafe: o.cafe || pick(CAFES),
      station: o.station || pick(STATIONS),
      bay: o.bay || int(1, 4),
      placedAt,
      eta: new Date(now + (o.etaIn != null ? o.etaIn : int(20, 35)) * MIN),
      items: o.items || makeItems(members),
      notes: o.notes !== undefined ? o.notes : rnd() < 0.3 ? pick(NOTES) : '',
      serving: o.serving || (rnd() < 0.6 ? 'Reusable' : 'Disposable'),
      status: o.status || 'placed',
      delay: o.delay || null,
      cancelNote: o.cancelNote || '',
      history: [{ at: placedAt, text: 'Order placed' }],
    };
    order.trays = members.length;
    if (o.prepAgo != null || ['prep', 'ready', 'completed'].includes(order.status)) {
      const t = new Date(now - (o.prepAgo != null ? o.prepAgo : Math.max(0, (o.placedAgo || 0) - 2)) * MIN);
      order.history.push({ at: t, text: 'Prep started' });
    }
    if (order.delay) order.history.push({ at: new Date(now - 4 * MIN), text: `ETA pushed +${order.delay.mins}m (${order.delay.reason})` });
    if (o.readyAgo != null) {
      order.readyAt = new Date(now - o.readyAgo * MIN);
      order.history.push({ at: order.readyAt, text: 'Marked ready' });
    }
    if (o.completedAgo != null) {
      order.completedAt = new Date(now - o.completedAgo * MIN);
      order.history.push({ at: order.completedAt, text: 'Picked up' });
    }
    if (order.status === 'cancelled') {
      order.history.push({ at: new Date(now - (o.cancelledAgo || 20) * MIN), text: `Cancelled: ${order.cancelNote}` });
    }
    return order;
  }

  function seed(now) {
    s = 42;
    lastHosts = [];
    const t = +now;
    const specs = [
      // Matches the Figma example row.
      {
        id: 4471, host: 'Miriam L.', group: ['Dev P.', 'Sofia R.', 'Kenji T.'], cafe: 'Marketplace Borregas',
        station: 'Station A', bay: 2, placedAgo: 10, etaIn: 10, status: 'prep', notes: 'No cutlery requested',
        serving: 'Reusable',
        items: [
          { name: 'Dark Roast Coffee', qty: 1, member: 'Miriam L.' }, { name: 'Breakfast Burrito', qty: 1, member: 'Miriam L.' },
          { name: 'Avocado Toast', qty: 1, member: 'Dev P.' }, { name: 'Cold Brew', qty: 1, member: 'Dev P.' },
          { name: 'Greek Yogurt Parfait', qty: 1, member: 'Sofia R.' }, { name: 'Matcha Latte', qty: 1, member: 'Sofia R.' },
          { name: 'Shakshuka', qty: 1, member: 'Kenji T.' }, { name: 'Fruit Cup', qty: 1, member: 'Kenji T.' },
        ],
      },
      { placedAgo: 2, etaIn: 28 }, { placedAgo: 4, etaIn: 21 }, { placedAgo: 1, etaIn: 33 },
      { placedAgo: 6, etaIn: 14 }, { placedAgo: 3, etaIn: 40 }, { placedAgo: 0, etaIn: 25 },
      { placedAgo: 14, etaIn: 4, status: 'prep' },
      { placedAgo: 18, etaIn: -3, status: 'prep' },
      { placedAgo: 22, etaIn: -6, status: 'prep', groupSize: 4 },
      { placedAgo: 9, etaIn: 12, status: 'prep' },
      { placedAgo: 12, etaIn: 8, status: 'prep', delay: { mins: 5, reason: 'Station Rush' } },
      { placedAgo: 20, etaIn: -2, status: 'ready', readyAgo: 3 },
      { placedAgo: 25, etaIn: -8, status: 'ready', readyAgo: 9 },
      { placedAgo: 40, etaIn: -20, status: 'ready', readyAgo: 22 },
      { placedAgo: 50, etaIn: -30, status: 'completed', readyAgo: 35, completedAgo: 30 },
      { placedAgo: 60, etaIn: -40, status: 'completed', readyAgo: 44, completedAgo: 41 },
      { placedAgo: 35, etaIn: -10, status: 'cancelled', cancelNote: 'Out of stock: Miso Salmon', cancelledAgo: 30 },
    ];
    let next = 4458;
    return specs.map((sp) => {
      let id = sp.id;
      if (!id) {
        if (next === 4471) next++;
        id = next++;
      }
      return makeOrder(t, id, sp);
    });
  }

  window.KDS_DATA = { seed, makeOrder, DELAY_REASONS: ['Station Rush', 'Ingredient Shortage', 'Equipment Issue', 'Large Group Order'] };
})();
