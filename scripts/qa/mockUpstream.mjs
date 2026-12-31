const real = globalThis.fetch;
const GENRES = [28, 12, 35, 18, 878, 10749, 53, 27, 16];
const LANGS = ['en', 'hi', 'ta', 'te', 'ml', 'ko'];
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const mk = (id) => { const i = id - 1000; return { id, title: `Fixture Movie ${i}`, original_title: `Fixture Movie ${i}`, overview: `Overview of fixture movie ${i}.`, release_date: day(-(i % 60) + 20), poster_path: `/p${i}.jpg`, backdrop_path: `/b${i}.jpg`, vote_average: 5 + (i % 50) / 10, vote_count: 500 + i * 13, popularity: 100 - i, original_language: LANGS[i % LANGS.length], genre_ids: [GENRES[i % GENRES.length], GENRES[(i + 3) % GENRES.length]], adult: false }; };
const ALL = Array.from({ length: 80 }, (_, k) => mk(1000 + k));
const detail = (id) => { const m = mk(id), i = id - 1000; return { ...m, genres: m.genre_ids.map((g) => ({ id: g, name: 'Genre' + g })), runtime: 90 + (i % 60), tagline: 'Tagline ' + i, status: 'Released', external_ids: { imdb_id: 'tt' + String(2000000 + i).padStart(7, '0') }, credits: { cast: Array.from({ length: 6 }, (_, c) => ({ id: 5000 + c, name: `Actor ${c}`, character: `Role ${c}`, profile_path: `/a${c}.jpg`, order: c })), crew: [{ job: 'Director', name: 'Director ' + i, id: 7000 }] }, videos: { results: [{ site: 'YouTube', type: 'Trailer', official: true, key: 'dQw4w9WgXcQ', name: 'Official Trailer' }] }, release_dates: { results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: m.release_date + 'T00:00:00.000Z', certification: 'UA' }] }] }, 'watch/providers': { results: { IN: { flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/n.jpg' }] } } }, reviews: { results: [{ author: 'Reviewer', content: 'Great movie.', author_details: { rating: 8 } }] }, production_companies: [], spoken_languages: [{ english_name: 'English' }] }; };
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init) => {
  const u = new URL(typeof input === 'string' ? input : input.url ?? String(input));
  if (u.hostname === 'api.themoviedb.org') {
    const p = u.pathname.replace('/3/', '');
    if (p === 'discover/movie') { const page = +(u.searchParams.get('page') || 1); const lang = u.searchParams.get('with_original_language'); let list = ALL; if (lang) list = list.filter((m) => m.original_language === lang); return json({ page, total_pages: 4, results: list.slice((page - 1) * 20, page * 20) }); }
    if (p === 'search/movie') { const q = (u.searchParams.get('query') || '').toLowerCase(); return json({ results: q.includes('zzzz') ? [] : ALL.filter((m) => m.title.toLowerCase().includes(q) || q.includes('fixture')).slice(0, 20) }); }
    if (p === 'search/person') return json({ results: [{ id: 5000, name: 'Actor 0', known_for: [] }] });
    if (p.startsWith('find/')) return json({ movie_results: [mk(1000 + (parseInt(p.slice(-3)) || 0))] });
    if (/^movie\/\d+$/.test(p)) return json(detail(+p.split('/')[1]));
    if (/^person\/\d+\/movie_credits$/.test(p)) return json({ cast: ALL.slice(0, 8) });
    if (/^person\/\d+$/.test(p)) return json({ id: 5000, name: 'Actor 0', biography: 'Bio', profile_path: '/a0.jpg', birthday: '1980-01-01' });
    return json({ status_message: 'not found' }, 404);
  }
  if (u.hostname === 'www.omdbapi.com') {
    const imdb = u.searchParams.get('i') || 'tt2000001';
    const idx = Number(imdb.replace(/^tt/, '')) - 2000000;
    const fixture = Number.isInteger(idx) && idx >= 0 && idx < ALL.length ? ALL[idx] : null;
    const year = (fixture ? fixture.release_date : day(0)).slice(0, 4);
    return json({ Response: 'True', imdbID: imdb, Title: u.searchParams.get('t') || 'Fixture', Year: year, Type: 'movie', imdbRating: '7.4', imdbVotes: '12,345', Plot: 'Plot' });
  }
  if (u.hostname === 'www.district.in') {
    const citySlug = (u.pathname.match(/\/movies\/([a-z0-9-]+)-movie-tickets/i)?.[1] || 'bengaluru').toLowerCase();
    const html = ALL.slice(0, 30).map((m, idx) => `<a href="/movies/fixture-movie-${idx}-movie-tickets-in-${citySlug}-MV${200000 + idx}">Fixture Movie ${idx}</a>`).join('');
    return new Response(`<html><body>${html}</body></html>`, { status: 200, headers: { 'content-type': 'text/html' } });
  }
  if (u.hostname === 'api3.pvrcinemas.com') {
    return json({
      result: 'success',
      output: {
        mv: ALL.slice(0, 30).map((m, idx) => ({ id: String(35000 + idx), n: `FIXTURE MOVIE ${idx}`, filmName: `FIXTURE MOVIE ${idx} (HINDI)` })),
      },
    });
  }
  if (u.hostname === 'lite.duckduckgo.com') {
    const q = (u.searchParams.get('q') || '').toLowerCase();
    const idx = q.match(/fixture movie (\d+)/)?.[1] || '0';
    return new Response(`<a href="https://in.bookmyshow.com/movies/bengaluru/fixture-movie-${idx}/ET004500${String(idx).padStart(2, '0')}">Book</a>`, {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  }
  return real(input, init);
};
