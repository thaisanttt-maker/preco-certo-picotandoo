export const photoLimit = 6;
export const validPhotos = photos => photos === undefined || Array.isArray(photos) && photos.length <= photoLimit &&
  photos.every(photo => photo && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(photo.id) &&
    typeof photo.name === 'string' && photo.name.length > 0 && photo.name.length <= 100);
export const photoUrl = photo => '/api/order-photos?id=' + encodeURIComponent(photo.id);

export async function uploadPhoto(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 15*1024*1024)
    throw Error('Escolha uma foto JPG, PNG ou WebP de até 15 MB.');
  const bitmap = await createImageBitmap(file,{imageOrientation:'from-image'});
  const scale = Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1,Math.round(bitmap.width*scale));
  canvas.height = Math.max(1,Math.round(bitmap.height*scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  const data = canvas.toDataURL('image/jpeg',0.86).split(',')[1];
  const response = await fetch('/api/order-photos',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:file.name.slice(0,100),data})});
  if (!response.ok) throw Error(response.status===401 ? 'Sua sessão expirou. Entre novamente antes de anexar.' : 'Não foi possível enviar a foto. Tente novamente.');
  const photo = await response.json();
  if (!validPhotos([photo])) throw Error('Resposta inválida ao enviar a foto.');
  return photo;
}
