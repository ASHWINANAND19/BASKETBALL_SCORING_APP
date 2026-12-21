// Backend base URL. Override for local dev: REACT_APP_API_URL=http://localhost:10000 npm start
const api_url = process.env.REACT_APP_API_URL || 'https://basketball-scoring-app.onrender.com';
export default api_url;
