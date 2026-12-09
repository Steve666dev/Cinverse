export interface Review {
  author: string;
  rating?: number;
  text: string;
  date?: string;
}

export interface CastMember {
  id?: number;         // TMDB person ID
  name: string;        // Actor name
  character?: string;  // Character played in the film
  photo?: string;      // Profile headshot image URL
}

export interface ActorDetails {
  id: number;
  name: string;
  photo?: string;
  biography?: string;
  birthday?: string;
  placeOfBirth?: string;
  knownForDepartment?: string;
  movies: Movie[];
}

export interface WatchProvider {
  id?: number;
  name: string;
  logo?: string;
  type: 'stream' | 'rent' | 'buy' | 'free';
  url: string;
  quality?: string;
  badge?: string;
}

export interface Movie {
  id: number;
  tmdbId?: number;
  t: string;       // Title
  y: number;       // Year
  releaseDate?: string;
  g: string;       // Genre
  genre_ids?: number[];
  r: number;       // Rating
  runtime: number;
  dir: string;     // Director
  tagline: string;
  blurb: string;
  mood: string[];
  motif: string;
  lang?: string;   // Original language code e.g. 'en', 'hi', 'ko'
  cast?: string;   // Starring cast / actors text summary
  castMembers?: CastMember[]; // Full cast with photos & character details
  img?: string;
  trailerUrl?: string;
  trailerYoutubeId?: string;
  reviews?: Review[];
  isAdult?: boolean; // Flag for age restriction
  watchProviders?: WatchProvider[];
  watchUrl?: string; // Direct JustWatch / official watch hub link
  imdbId?: string;
  imdbRating?: string;
  imdbVotes?: string;
}
