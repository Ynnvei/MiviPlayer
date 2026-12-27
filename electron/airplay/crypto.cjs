// Electron's BoringSSL omits Node's ChaCha20-Poly1305 cipher. Install the
// maintained, authenticated implementation only in the isolated AirPlay worker,
// before the sender's ESM modules capture their node:crypto imports.
const {chacha20poly1305}=require('@noble/ciphers/chacha');
function cipher(key,nonce,decrypt=false){
  let aad=Buffer.alloc(0),tag,parts=[],finished=false,verified=false;
  if(key.length!==32||nonce.length!==12)throw Error('Invalid AirPlay cipher key or nonce');
  return {
    setAAD(value){aad=Buffer.from(value);return this;},
    setAuthTag(value){if(value.length!==16)throw Error('Invalid authentication tag');tag=Buffer.from(value);return this;},
    update(value){
      if(finished)throw Error('Cipher already finalized');
      if(decrypt){if(!tag)throw Error('Missing authentication tag');const plain=chacha20poly1305(key,nonce,aad).decrypt(Buffer.concat([Buffer.from(value),tag]));verified=true;return Buffer.from(plain);}
      parts.push(Buffer.from(value));return Buffer.alloc(0);
    },
    final(){
      if(finished)throw Error('Cipher already finalized');finished=true;
      if(decrypt){if(!verified)throw Error('Unauthenticated AirPlay frame');return Buffer.alloc(0);}
      const encrypted=Buffer.from(chacha20poly1305(key,nonce,aad).encrypt(Buffer.concat(parts)));parts=[];tag=Buffer.from(encrypted.subarray(-16));return encrypted.subarray(0,-16);
    },
    getAuthTag(){if(!finished||!tag)throw Error('Cipher not finalized');return Buffer.from(tag);},
  };
}
function install(){
  const crypto=require('node:crypto');
  if(crypto.getCiphers().includes('chacha20-poly1305'))return;
  const encrypt=crypto.createCipheriv,decrypt=crypto.createDecipheriv;
  crypto.createCipheriv=(name,key,nonce,options)=>name==='chacha20-poly1305'?cipher(key,nonce):encrypt(name,key,nonce,options);
  crypto.createDecipheriv=(name,key,nonce,options)=>name==='chacha20-poly1305'?cipher(key,nonce,true):decrypt(name,key,nonce,options);
  require('node:module').syncBuiltinESMExports();
}
module.exports={cipher,install};
