const form=document.getElementById('login-form');
const error=document.getElementById('login-error');
const toggle=document.getElementById('setup-toggle');
const submit=document.getElementById('login-submit');
let setup=false;
function setupMode(){
  setup=true;
  document.getElementById('setup-fields').hidden=false;
  form.elements.key.required=true;
  form.elements.confirmation.required=true;
  form.elements.password.minLength=12;
  form.elements.password.autocomplete='new-password';
  document.getElementById('login-description').textContent='Crie seu acesso para entrar no Ateliê Picotandoo.';
  submit.textContent='Criar acesso e entrar';
  toggle.hidden=true;
  try {form.elements.key.value=localStorage.getItem('picotandoo.sync.v1')??'';}catch{}
}
toggle.addEventListener('click',setupMode);
try{
 const response=await fetch('/api/auth',{cache:'no-store'});
 if(!response.ok)throw Error();
 const state=await response.json();
 if(state.authenticated)location.replace('/');
 else if(state.setup)setupMode();
}catch{document.getElementById('login-status').textContent='Não foi possível verificar o acesso. Confira sua conexão e atualize a página.';}
form.addEventListener('submit',async event=>{
 event.preventDefault();
 error.hidden=true;
 if(setup&&form.elements.password.value!==form.elements.confirmation.value){
  error.textContent='As senhas precisam ser iguais.';error.hidden=false;return;
 }
 submit.disabled=true;
 try{
  const response=await fetch('/api/auth',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action:setup?'setup':'login',email:form.elements.email.value,password:form.elements.password.value,key:form.elements.key.value})});
  const result=await response.json();
  if(!response.ok)throw Error(result.error??'Não foi possível entrar.');
  form.reset();location.replace('/');
 }catch(problem){error.textContent=problem.message||'Falha de conexão. Tente novamente.';error.hidden=false;}
 finally{submit.disabled=false;}
});
