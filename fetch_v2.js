const https = require('https');

const q_v2 = JSON.stringify({
  operationName: 'SearchPosts',
  query: 'query SearchPosts($keyword: String!, $offset: Int) { searchPosts(keyword: $keyword, offset: $offset) { count posts { id title } } }',
  variables: {keyword: 'velog', offset: 0}
});

const req = https.request('https://v2.velog.io/graphql', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(q_v2)
  }
}, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => console.log('v2 API Response:', body));
});
req.write(q_v2);
req.end();

const q_v3 = JSON.stringify({
  operationName: 'SearchPosts',
  query: 'query SearchPosts($keyword: String!, $offset: Int) { searchPosts(keyword: $keyword, offset: $offset) { count posts { id title } } }',
  variables: {keyword: 'velog', offset: 0}
});

const req3 = https.request('https://v3.velog.io/graphql', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(q_v3)
  }
}, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => console.log('v3 API Response:', body));
});
req3.write(q_v3);
req3.end();
