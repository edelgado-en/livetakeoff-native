const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
function loader(mocks={},globals={}){
 const cache={};
 function load(file){
  const full=path.resolve(root,file);
  if(cache[full])return cache[full].exports;
  const module={exports:{}};cache[full]=module;
  const compiled=ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText;
  vm.runInNewContext(compiled,{module,exports:module.exports,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,console,FormData,process,__DEV__:false,...globals,require(name){
   if(Object.hasOwn(mocks,name))return mocks[name];
   if(name.startsWith('.')){let next=path.resolve(path.dirname(full),name);if(!path.extname(next))next+=fs.existsSync(next+'.ts')?'.ts':'.tsx';return load(next);}
   return require(name);
  }},{filename:full});return module.exports;
 }return load;
}

module.exports={loader};
