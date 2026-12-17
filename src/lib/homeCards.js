// The cards on Today, in their default order (see components/CardStack.jsx).
// half: can sit at half width next to another half card; 'on' means that's how it starts out.
// Classic keeps its original order and full-width cards.
const SKIN = [
  { id: 'workout', title: 'Workout' },
  { id: 'week', title: 'This week' },
  { id: 'protein', title: 'Protein' },
  { id: 'stretch', title: 'Tonight’s stretch', half: 'on' },
  { id: 'weight', title: 'Weight', half: 'on' },
  { id: 'vert', title: 'Vertical', half: 'on' },
  { id: 'routines', title: 'Warm-ups & stretches', half: 'on' },
];
const CLASSIC = ['workout', 'stretch', 'routines', 'week', 'protein', 'weight', 'vert'].map((id) => ({ id, title: SKIN.find((c) => c.id === id).title }));

export const todayCards = (skin) => (skin ? SKIN : CLASSIC);
