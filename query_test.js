const https = require('https');
const data = JSON.stringify({
  operationName: 'SearchPosts',
  query: 'query SearchPosts($keyword: String!) { searchPosts(keyword: $keyword) { count posts { id title } } }',
  variables: {keyword: 'velog'}
});

const req = https.request('https://v3.velog.io/graphql', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(data)
  }
}, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => console.log('v3:', body));
});
req.write(data);
req.end();

const req2 = https.request('https://v2.velog.io/graphql', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(data)
  }
}, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => console.log('v2:', body));
});
req2.write(data);
req2.end();
