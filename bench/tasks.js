// Five fixed tasks. `ok` decides success from the page's real state, never from
// what the model says. `plan` is used only by the mock model.
const nav = (page) => ({ sel: `#nav-${page}` });

export const TASKS = [
  {
    id: 'open-page',
    what: 'One click',
    start: 'Dashboard',
    say: [{ text: 'open the network page' }],
    ok: (s) => s.page === 'Network',
    plan: (s) => (s.page === 'Network' ? [] : [{ a: 'click', ...nav('Network') }]),
  },
  {
    id: 'search',
    what: 'Click and type',
    start: 'Devices',
    say: [{ text: 'search for printer in the devices list' }],
    ok: (s) => s.search.trim().toLowerCase() === 'printer',
    plan: (s) => (s.search ? [] : [{ a: 'click', sel: '#search' }, { a: 'type', text: 'printer' }]),
    single: (s, history) => (s.search ? [] : history.length ? [{ a: 'type', text: 'printer' }] : [{ a: 'click', sel: '#search' }]),
  },
  {
    id: 'ticket',
    what: 'Multi-step form',
    start: 'Tickets',
    say: [{ text: 'create a high priority ticket with the title VPN not working' }],
    ok: (s) => s.tickets.length === 1 && s.tickets[0].priority === 'High' && s.tickets[0].title.trim().toLowerCase() === 'vpn not working',
    plan: (s) =>
      s.tickets.length
        ? []
        : [
            { a: 'click', sel: '#title' },
            { a: 'type', text: 'VPN not working' },
            { a: 'click', sel: '.lv:nth-of-type(3)' },
            { a: 'click', sel: '#create' },
          ],
    single: (s, history, plan) => (s.tickets.length ? [] : plan.slice(history.length)),
  },
  {
    id: 'moving-ui',
    what: 'Page shifts while the model is thinking',
    start: 'Services',
    say: [{ text: 'restart the print spooler service' }],
    shiftAfterCallMs: 150,
    unwanted: (s) => s.restarted.filter((x) => x !== 'Print Spooler').length,
    ok: (s) => s.restarted.length === 1 && s.restarted[0] === 'Print Spooler',
    plan: (s) => (s.restarted.length ? [] : [{ a: 'click', sel: '[data-svc="Print Spooler"]' }]),
  },
  {
    id: 'change-mind',
    what: 'User corrects themselves',
    start: 'Dashboard',
    say: [{ text: 'open the devices page' }, { text: 'no wait open the tickets page', pauseMs: 900 }],
    unwanted: (s) => s.visited.filter((p) => p === 'Devices').length, // opened the page the user took back
    ok: (s) => s.page === 'Tickets',
    plan: (s, text) => {
      const want = /ticket/.test(text) ? 'Tickets' : 'Devices';
      return s.page === want ? [] : [{ a: 'click', ...nav(want) }];
    },
  },
];
