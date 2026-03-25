const https = require('https');

https.get('https://velog.io/search?q=test', (res) => {
  let html = '';
  res.on('data', chunk => html += chunk);
  res.on('end', () => {
    // Look for script tags
    const scriptRegex = /<script[^>]+src="(\/_next\/static\/chunks\/[^"]+\.js)"/g;
    let match;
    let scripts = [];
    while ((match = scriptRegex.exec(html)) !== null) {
      scripts.push(match[1]);
    }
    
    // Fallback: Velog moved to Next.js?
    // Velog uses Next.js now.
    
    scripts.forEach(src => {
      https.get('https://velog.io' + src, (res2) => {
        let js = '';
        res2.on('data', chunk => js += chunk);
        res2.on('end', () => {
          if (js.includes('keyword')) {
            const queries = js.match(/query\s+\w+\s*\([^)]*\)\s*\{[^}]+\}/g);
            if (queries) {
              queries.forEach(q => console.log('FOUND QUERY:', q));
            }
            // more aggressive regex for graphql strings
            const gqls = js.match(/(?:query|mutation)\s+\w+[\s\S]{10,200}/g);
            if (gqls) {
              gqls.forEach(q => {
                  if(q.includes('keyword')) console.log('GQL:', q.substring(0, 150));
              });
            }
          }
        });
      });
    });
  });
});
