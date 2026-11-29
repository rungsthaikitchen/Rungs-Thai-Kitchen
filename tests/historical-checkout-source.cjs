// These files are inputs to the old extraction proofs. Behaviour tests still
// import the working-tree modules, including changes made after extraction.
const {execFileSync}=require('node:child_process');
const beforeOrderContacts='a764a1dde6741f5f45761072a66c3259324e2b38';
const beforeSomTamRemoval='16a664e1d6cc43dac93f9018f34bef4bec0b4010';
module.exports=function historicalCheckoutSource(root,file){
 const commit=file==='customer-menu-catalogue.js'?beforeSomTamRemoval:beforeOrderContacts;
 return execFileSync('git',['show',commit+':'+file],{cwd:root,encoding:'utf8'});
};
