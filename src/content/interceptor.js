(function(){
  if(window.__yio)return;
  window.__yio=1;
  window.__yioCaptures=[];
  function _capture(url,d){
    try{
      var cap={url:url,ts:Date.now()};
      var ao=d&&d.data&&d.data.product&&d.data.product.allOffers;
      if(Array.isArray(ao)){
        cap.sellerCount=ao.length;
        cap.sellerIds=ao.map(function(o){return{id:o.sellerId,name:o.sellerDisplayName||o.sellerName,offerId:o.offerId};});
        cap.allOffers=ao;
      }
      window.__yioCaptures.push(cap);
    }catch(e){}
  }

  // ── Fetch proxy: content script asks MAIN world to fetch as the page ──────────
  window.addEventListener('message',function(ev){
    if(!ev.data||ev.data.__yioFetch!==1)return;
    var id=ev.data.id,url=ev.data.url,opts=ev.data.opts||{};
    _f.call(window,url,opts).then(function(r){
      var status=r.status;
      return r.text().then(function(text){
        window.postMessage({__yioFetchResult:1,id:id,status:status,text:text},'*');
      });
    }).catch(function(err){
      window.postMessage({__yioFetchResult:1,id:id,status:0,text:'',error:String(err)},'*');
    });
  });

  var _f=window.fetch;
  window.fetch=function(input,init){
    var url=typeof input==='string'?input:(input&&input.url)||'';
    var p=_f.apply(this,arguments);
    p.then(function(r){
      if(r.ok&&/\/(api|orchestra|graphql)\//i.test(url)){
        r.clone().json().then(function(d){
          window.postMessage({__yio:1,url:url,data:d},'*');
          _capture(url,d);
        }).catch(function(){});
      }
    }).catch(function(){});
    return p;
  };
  var _XHR=window.XMLHttpRequest;
  function HookedXHR(){
    var x=new _XHR();
    var _open=x.open.bind(x);
    var _url='';
    x.open=function(m,u){_url=u||'';return _open.apply(x,arguments);};
    x.addEventListener('load',function(){
      if(x.status>=200&&x.status<300&&/\/(api|orchestra|graphql)\//i.test(_url)){
        try{var d=JSON.parse(x.responseText);window.postMessage({__yio:1,url:_url,data:d},'*');_capture(_url,d);}catch(e){}
      }
    });
    return x;
  }
  HookedXHR.prototype=_XHR.prototype;
  window.XMLHttpRequest=HookedXHR;
})();
