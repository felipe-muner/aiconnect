// The bookshop's catalog and its one search tool, which the MCP server of server.mjs serves to the chat.

export const BOOKS = [
  { title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', mood: ['thoughtful', 'cold'], pages: 304 },
  { title: 'Piranesi', author: 'Susanna Clarke', mood: ['dreamy', 'calm', 'mysterious'], pages: 272 },
  { title: 'The Hobbit', author: 'J. R. R. Tolkien', mood: ['cosy', 'adventurous'], pages: 310 },
  { title: 'Project Hail Mary', author: 'Andy Weir', mood: ['funny', 'adventurous', 'hopeful'], pages: 496 },
  { title: 'Gilead', author: 'Marilynne Robinson', mood: ['calm', 'thoughtful', 'hopeful'], pages: 247 },
];

export const SEARCH_BOOKS = 'search_books';

export const BOOK_TOOLS = [
  {
    name: SEARCH_BOOKS,
    description: 'Find books in the catalog by mood and maximum length.',
    inputSchema: {
      type: 'object',
      properties: {
        mood: { type: 'string', description: 'One mood word, such as calm, funny or adventurous' },
        maxPages: { type: 'number' },
      },
    },
  },
];

export function searchBooks(args) {
  const mood = typeof args.mood === 'string' ? args.mood.toLowerCase() : null;
  const maxPages = typeof args.maxPages === 'number' ? args.maxPages : Infinity;
  return BOOKS.filter((book) => (!mood || book.mood.includes(mood)) && book.pages <= maxPages);
}
