const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export const getApiBase = () => (local ? 'http://localhost:5001/api' : '/api');
export const detectActiveBackend = async () => getApiBase();
