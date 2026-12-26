async function checkBundle() {
  const htmlRes = await fetch('https://auction-azure-alpha.vercel.app');
  const html = await htmlRes.text();
  const match = html.match(/\/assets\/[^"]+\.js/);
  if (!match) return console.log('No asset match');
  const jsUrl = 'https://auction-azure-alpha.vercel.app' + match[0];
  console.log('JS URL:', jsUrl);
  const jsText = await (await fetch(jsUrl)).text();
  console.log('Contains jsueq:', jsText.includes('jsueq'));
  console.log('Contains jsueg:', jsText.includes('jsueg'));
  const urls = jsText.match(/https:\/\/[a-z0-9]+\.supabase\.co/g);
  console.log('Supabase URLs in bundle:', urls);
}
checkBundle();
