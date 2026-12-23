/**
 * The tour, one stop per page or feature. `target` is the `data-tour` name of
 * the thing to light up; without one on screen the card simply sits in the middle.
 */
export type TourStop = {
  group: string;
  /** Short name for the list of stops. */
  name: string;
  path: string;
  target: string;
  title: string;
  body: string;
  points?: { name: string; text: string }[];
  /** Has a tour of its own, which this one can hand over to and be handed back by. */
  opens?: { path: string; label: string };
  /** Where the phone layout differs. */
  phone?: { target?: string; body?: string };
};

export const TOUR_STOPS: TourStop[] = [
  {
    group: 'Every day',
    name: 'Dashboard',
    path: '/dashboard',
    target: 'today',
    title: 'Dashboard: how today is going',
    body: 'The hours you’ve tracked, the tasks still open, and whether your goals got any time this week.',
  },
  {
    group: 'Every day',
    name: 'Calendar',
    path: '/dashboard',
    target: 'calendar',
    title: 'Your time on a calendar',
    body: 'Everything you track lands here. Forgot to start the timer? Drag over the hours and they’re added.',
    phone: { body: 'Everything you track lands here. Forgot to start the timer? Tap the hour and add it.' },
  },
  {
    group: 'Every day',
    name: 'Timer',
    path: '/timer',
    target: 'timer',
    title: 'Timer: track what you’re doing',
    body: 'Type what you’re working on and press play. Stop saves it. Pick a project too, and your reports will sort themselves.',
  },
  {
    group: 'Every day',
    name: 'Tasks and habits',
    path: '/tasks',
    target: 'tasks',
    title: 'Tasks: get it out of your head',
    body: 'Write it the way you’d say it. “Pay rent fri !high” sets the day and the priority. Things you repeat go under Habits.',
  },
  {
    group: 'Your alter ego',
    name: 'Ask it anything',
    path: '/dashboard',
    target: 'ask',
    title: 'Ask: talk to your alter ego',
    body: 'It can see your hours, tasks and goals. Ask it to plan your day, or what to do when you’re stuck.',
    phone: {
      target: 'quick-add',
      body: 'Under this button, tap “Ask your alter ego”. It can see your hours, tasks and goals. Timers, tasks and focus sessions start here too.',
    },
  },
  {
    group: 'Your alter ego',
    name: 'Its four pages',
    path: '/dashboard',
    target: 'alter-ego',
    title: 'Your alter ego has its own pages',
    body: 'They open in their own view. The tour can take you through them, then bring you back here.',
    points: [
      { name: 'Talk', text: 'the full chat' },
      { name: 'Today', text: 'your morning and evening check-in' },
      { name: 'Insights', text: 'what you meant to do, next to what you did' },
      { name: 'Memory', text: 'what it knows about you, and how to correct it' },
    ],
    phone: { target: 'more', body: 'Find them under More. The tour can take you through them, then bring you back here.' },
    opens: { path: '/coach/chat?tour=1', label: 'Show me those' },
  },
  {
    group: 'Looking back',
    name: 'Reports',
    path: '/reports',
    target: 'page-title',
    title: 'Reports: where your time went',
    body: 'Hours by day, project or goal, next to the period before. It fills in as you track.',
  },
  {
    group: 'Looking back',
    name: 'Sleep',
    path: '/sleep',
    target: 'sleep',
    title: 'Sleep: when to go to bed',
    body: 'Say when you get up and it works out your bedtime. Sign off at night, and it keeps a record of each one.',
  },
  {
    group: 'Work and clients',
    name: 'Projects',
    path: '/projects',
    target: 'page-title',
    title: 'Projects: what you track against',
    body: 'Each project has a colour, so your calendar and reports are easy to read.',
  },
  {
    group: 'Work and clients',
    name: 'Clients',
    path: '/clients',
    target: 'page-title',
    title: 'Clients: who the work is for',
    body: 'Put projects under a client to see all the time they got. Not client work? You can ignore this page.',
  },
  {
    group: 'Work and clients',
    name: 'Invoices',
    path: '/invoices',
    target: 'page-title',
    title: 'Invoices: get paid for your hours',
    body: 'Mark time as billable with the $ when you track it. It collects here by client, ready to invoice.',
  },
  {
    group: 'Work and clients',
    name: 'Tags',
    path: '/tags',
    target: 'page-title',
    title: 'Tags: what kind of work it was',
    body: 'Labels like “meeting” or “writing” that work across every project.',
  },
  {
    group: 'Making it yours',
    name: 'Search',
    path: '/dashboard',
    target: 'search',
    title: 'Search: the fast way to anything',
    body: 'Jump to a page, start a timer or add a task from one box.',
  },
  {
    group: 'Making it yours',
    name: 'Profile',
    path: '/profile',
    target: 'goals',
    title: 'Profile: your goals and routine',
    body: 'Add goals, set which matters most, and change your hours or how your alter ego talks to you.',
  },
  {
    group: 'Making it yours',
    name: 'Settings',
    path: '/settings',
    target: 'page-title',
    title: 'Settings: how the app behaves',
    body: 'Your daily target, light or dark, shortcuts, and a copy of your data. You can start this tour again from here.',
  },
];
