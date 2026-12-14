// Local acceptance builds can target an isolated API. Release builds always use
// the production API, even if a developer override was left in the environment.
export const API_BASE_URL = typeof __DEV__ !== 'undefined' && __DEV__ && process.env.EXPO_PUBLIC_API_BASE_URL
  ? process.env.EXPO_PUBLIC_API_BASE_URL : 'https://api-livetakeoff.herokuapp.com/api';
