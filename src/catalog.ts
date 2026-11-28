// Category names only — this is the payload every visit precaches, and the picker never
// shows a subject name. Everything else is derived: a subject's category is its slug
// prefix, its name is the slug title-cased, and a category's subjects are the keys of
// its word module. No DOM, no network, no imports.

export type Category = {id:string, name:string};

export const CATEGORIES: Category[] = [
  { id: 'nature', name: 'Nature' },
  { id: 'food', name: 'Food & Drink' },
  { id: 'sports', name: 'Sports & Games' },
  { id: 'animals', name: 'Animals' },
  { id: 'home', name: 'Home' },
  { id: 'travel', name: 'Travel' },
  { id: 'science', name: 'Science' },
  { id: 'space', name: 'Space' },
  { id: 'music', name: 'Music' },
  { id: 'art', name: 'Art' },
  { id: 'books', name: 'Books & Writing' },
  { id: 'movies', name: 'Movies & TV' },
  { id: 'jobs', name: 'Jobs' },
  { id: 'school', name: 'School' },
  { id: 'body', name: 'The Body' },
  { id: 'health', name: 'Health' },
  { id: 'tech', name: 'Technology' },
  { id: 'vehicles', name: 'Vehicles' },
  { id: 'clothing', name: 'Clothing' },
  { id: 'celebrations', name: 'Celebrations' },
  { id: 'myth', name: 'Myth & Fantasy' },
  { id: 'history', name: 'History' },
  { id: 'places', name: 'Cities & Places' },
  { id: 'feelings', name: 'Feelings' },
  { id: 'garden', name: 'Garden' },
];

export const findCategory = (id: string): Category|null => CATEGORIES.find(c => c.id === id) ?? null;

/** A subject's category is the slug prefix before the slash: 'nature/birds' -> 'nature'. */
export const categoryOf = (subjectId: string): string => subjectId.split('/')[0];

/** A subject's display name is its slug, title-cased word by word:
 * 'sports/card-games' -> 'Card Games'. */
export const subjectName = (subjectId: string): string => {
  const slug = subjectId.split('/')[1] ?? '';
  return slug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
};
