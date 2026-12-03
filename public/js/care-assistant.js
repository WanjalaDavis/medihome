(()=>{
 const root=document.getElementById('mhAiWidget');if(!root)return;
 const panel=document.getElementById('mhAiPanel'),launch=document.getElementById('mhAiLaunch'),close=document.getElementById('mhAiClose');
 const form=document.getElementById('mhAiForm'),input=document.getElementById('mhAiInput'),messages=document.getElementById('mhAiMessages');
 const send=document.getElementById('mhAiSend'),imageInput=document.getElementById('mhAiImage'),attachment=document.getElementById('mhAiAttachment');
 const preview=document.getElementById('mhAiPreview'),fileName=document.getElementById('mhAiFileName'),voice=document.getElementById('mhAiVoice');
 let selectedImage=null,busy=false,recognition=null;const history=[];
 const open=()=>{panel.classList.add('is-open');panel.setAttribute('aria-hidden','false');launch.classList.add('is-hidden');setTimeout(()=>input.focus(),180);};
 const shut=()=>{panel.classList.remove('is-open');panel.setAttribute('aria-hidden','true');launch.classList.remove('is-hidden');};
 launch.addEventListener('click',open);close.addEventListener('click',shut);
 function addMessage(text,who='assistant',imageUrl=''){
  const wrap=document.createElement('div');wrap.className='mh-ai-message '+who;
  const bubble=document.createElement('div');bubble.className='mh-ai-bubble';bubble.textContent=text;
  if(imageUrl){const img=document.createElement('img');img.src=imageUrl;img.alt='Photo attached';img.className='mh-ai-sent-image';bubble.appendChild(img);}
  wrap.appendChild(bubble);if(who==='assistant'){const small=document.createElement('small');small.textContent='Care Assistant';wrap.appendChild(small);}
  messages.appendChild(wrap);messages.scrollTop=messages.scrollHeight;return wrap;
 }
 function setBusy(value){busy=value;send.disabled=value;input.disabled=value;send.innerHTML=value?'<span class="spinner-border spinner-border-sm"></span>':'<i class="bi bi-arrow-up"></i>';}
 function clearImage(){selectedImage=null;imageInput.value='';attachment.hidden=true;preview.removeAttribute('src');}
 document.getElementById('mhAiAttach').addEventListener('click',()=>imageInput.click());
 imageInput.addEventListener('change',()=>{
  const file=imageInput.files&&imageInput.files[0];if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)){addMessage('Please choose a JPG, PNG or WebP photo.','assistant');clearImage();return;}
  if(file.size>3.5*1024*1024){addMessage('That photo is too large. Please choose an image under 3.5 MB.','assistant');clearImage();return;}
  const reader=new FileReader();reader.onload=()=>{selectedImage={data:reader.result,name:file.name};preview.src=reader.result;fileName.textContent=file.name;attachment.hidden=false;};reader.readAsDataURL(file);
 });
 document.getElementById('mhAiRemoveImage').addEventListener('click',clearImage);
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const message=input.value.trim();if(!message&&!selectedImage)return;
  const image=selectedImage;addMessage(message||'Please look at this photo.', 'user',image?.data||'');input.value='';clearImage();setBusy(true);
  const typing=addMessage('Thinking…','assistant');
  try{
   const response=await fetch('/assistant/chat',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({_csrf:root.dataset.csrf,message,image:image?{data:image.data}:null,history,includeHealthContext:document.getElementById('mhAiHealthContext').checked})});
   const data=await response.json();typing.remove();
   if(!response.ok)throw new Error(data.error||'The assistant could not respond.');
   const answer=data.reply||'I could not prepare a response. Please try again.';addMessage(answer);history.push({role:'user',content:message||'Please look at this photo.'},{role:'assistant',content:answer});if(history.length>10)history.splice(0,history.length-10);
  }catch(err){typing.remove();addMessage(err.message||'Connection problem. Please try again.');}
  finally{setBusy(false);input.focus();}
 });
 input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();form.requestSubmit();}});
 voice.addEventListener('click',()=>{
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){addMessage('Voice input is not supported in this browser. You can type your message instead.');return;}
  if(recognition){recognition.stop();recognition=null;voice.classList.remove('is-listening');return;}
  recognition=new SR();recognition.lang='en-KE';recognition.interimResults=true;recognition.continuous=false;voice.classList.add('is-listening');
  recognition.onresult=e=>{let text='';for(let i=e.resultIndex;i<e.results.length;i++)text+=e.results[i][0].transcript;input.value=text;};
  recognition.onerror=()=>{voice.classList.remove('is-listening');recognition=null;};
  recognition.onend=()=>{voice.classList.remove('is-listening');recognition=null;};
  recognition.start();
 });
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&panel.classList.contains('is-open'))shut();});
})();
