const {chromium}=require('playwright'), assert=require('node:assert/strict'), path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{const b=await chromium.launch({headless:true});try{
 const page=await b.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve(__dirname,'../ask-chef-rung-preview.html')).href);
 await page.selectOption('#style','curry');await page.selectOption('#spice','0');await page.selectOption('#protein','crispy-chicken');
 await page.getByRole('button',{name:'Find my Thai favourites'}).click();
 assert.match(await page.locator('#results').innerText(),/Massaman Curry/);assert.match(await page.locator('#results').innerText(),/£9.50/);assert.match(await page.locator('#results').innerText(),/wheat \(gluten\)/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.getByLabel('I have a food allergy or intolerance').check();assert.equal(await page.locator('.dish').count(),0);assert.match(await page.locator('#results').innerText(),/Please speak to Chef Rung/);
 await page.getByRole('button',{name:'Reset preferences'}).click();assert.match(await page.locator('#results').innerText(),/Choose any preferences/);
 await page.setViewportSize({width:1440,height:900});await page.selectOption('#style','noodles');await page.selectOption('#protein','chicken');await page.getByRole('button',{name:'Find my Thai favourites'}).click();
 assert.equal(await page.locator('.dish').count(),3);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
 console.log('PASS: mobile and desktop recommendations, price, allergy stop, reset, no overflow or page errors');
} finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
