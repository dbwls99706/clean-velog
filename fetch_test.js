const https = require('https');

const q = JSON.stringify({
  operationName: 'SearchPosts',
  query: 'query SearchPosts($keyword: String!, $offset: Int) { searchPosts(keyword: $keyword, offset: $offset) { count posts { id } } }',
  variables: {keyword: 'velog', offset: 0, limit: 100}
});

const req = https.request('https://v2.velog.io/graphql', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(q) }
}, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => {
     let data = JSON.parse(body);
     console.log('Count:', data.data.searchPosts.count);
     console.log('Posts fetched:', data.data.searchPosts.posts.length);
  });
});
req.write(q);
req.end();
