(function(){
 const button=document.getElementById('enableMedicationPush');
 const status=document.getElementById('pushStatus');
 if(!button)return;
 const csrf=document.querySelector('input[name="_csrf"]')?.value||'';
 const say=t=>{if(status)status.textContent=t;};
 async function request(url,body){
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,_csrf:csrf})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Could not update notification settings.');
  return data;
 }
 button.addEventListener('click',async()=>{
  button.disabled=true;
  try{
   if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))throw new Error('This browser does not support web push notifications.');
   if(!window.isSecureContext)throw new Error('Browser push requires HTTPS (localhost is supported for local testing).');
   const permission=await Notification.requestPermission();
   if(permission!=='granted')throw new Error('Notification permission was not granted. Enable it in browser site settings.');
   const keyResponse=await fetch('/medications/push/public-key');
   const keyData=await keyResponse.json();if(!keyResponse.ok||!keyData.publicKey)throw new Error(keyData.error||'Browser push is not configured on the server yet.');
   const registration=await navigator.serviceWorker.register('/service-worker.js');
   let subscription=await registration.pushManager.getSubscription();
   if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeKey(keyData.publicKey)});
   await request('/medications/push/subscribe',{subscription:subscription.toJSON()});
   say('Browser push notifications are enabled on this device.');
  }catch(e){say(e.message||'Could not enable browser notifications.');}
  finally{button.disabled=false;}
 });

 const disable=document.getElementById('disableMedicationPush');
 if(disable)disable.addEventListener('click',async()=>{
  disable.disabled=true;
  try{
   const registration=await navigator.serviceWorker.getRegistration('/service-worker.js');
   const subscription=registration&&await registration.pushManager.getSubscription();
   if(!subscription)throw new Error('No push subscription exists on this browser.');
   await request('/medications/push/unsubscribe',{endpoint:subscription.endpoint});
   await subscription.unsubscribe();
   say('Browser push notifications have been disabled on this device.');
   disable.remove();
  }catch(e){say(e.message||'Could not disable browser notifications.');}
  finally{disable.disabled=false;}
 });
 function decodeKey(value){const padding='='.repeat((4-value.length%4)%4);const raw=atob((value+padding).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
})();