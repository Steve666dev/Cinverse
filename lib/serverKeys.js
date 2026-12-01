export function getTmdbApiKey() {
  return (
    process.env.TMDB_KEY ||
    process.env.TMDB_API_KEY ||
    ''
  ).trim();
}

export function getOmdbApiKey() {
  return (
    process.env.OMDB_API_KEY ||
    process.env.OMDB_KEY ||
    ''
  ).trim();
}