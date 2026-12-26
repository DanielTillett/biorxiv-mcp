import axios from 'axios';

axios.defaults.adapter = async ({ url, params }) => {
  if (url.startsWith('https://www.ebi.ac.uk/')) {
    if (new URL(url).searchParams.get('query').startsWith('(incomplete)')) {
      return { data: { hitCount: 15, resultList: { result: [] } } };
    }
    if (new URL(url).searchParams.get('query').startsWith('(many)')) {
      return { data: { hitCount: 8, resultList: { result: [{ title: 'Example' }] } } };
    }
    if (!new URL(url).searchParams.get('query').startsWith('(one OR two) AND ')) {
      throw new Error('Expected grouped keywords');
    }
    return { data: { resultList: { result: [] } } };
  }
  if (url.endsWith('/na/json')) return { data: { collection: [{ title: 'Example' }] } };
  if (url === '/usage/m/biorxiv') return { data: { 'bioRxiv content statistics': [{ month: '2025-01' }] } };
  if (url.startsWith('/sum/')) return { data: '<html>error</html>' };
  if (url.startsWith('/funder/')) return { data: { messages: [{ status: 'no posts found' }], collection: [] } };
  if (params?.category === 'history') {
    return { data: { messages: [{ total: '12' }], collection: [{ title: 'Example', category: 'history' }] } };
  }
  if (params?.category !== 'cell_biology') throw new Error('Missing category');
  const row = url.endsWith('/0/json') ? { title: 'Example', category: 'other' }
    : { title: 'Example', category: 'Cell Biology' };
  return { data: { messages: [{ total: '2', status: 'ok' }], collection: [row] } };
};
