try {
  const response=await fetch('/api/auth',{cache:'no-store'});
  if(!response.ok)throw Error('Falha de conexão');
  const state=await response.json();
  if(!state.authenticated)location.replace('/login.html');
  else {
    await import('./app.js');
    document.documentElement.classList.remove('checking-session');
    document.getElementById('logout').addEventListener('click',async()=>{
      const response=await fetch('/api/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});
      if(response.ok)location.replace('/login.html');
      else alert('Não foi possível sair. Tente novamente.');
    });
  }
}catch{
  document.body.replaceChildren();
  const message=document.createElement('p');
  message.textContent='Não foi possível verificar seu acesso. Confira a conexão e atualize a página.';
  document.body.append(message);
  document.documentElement.classList.remove('checking-session');
}
