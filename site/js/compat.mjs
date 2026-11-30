if (!Math.sumPrecise) {
  Math.sumPrecise = numbers => {
    let sum=0, error=0, negativeZero=true, infinite=0;
    for (const value of numbers) {
      if(typeof value!=='number') throw new TypeError('Expected a number.');
      if(Number.isNaN(value)) return NaN;
      if(!Number.isFinite(value)) {
        if(infinite&&infinite!==Math.sign(value)) return NaN;
        infinite=Math.sign(value);
        continue;
      }
      if(!Object.is(value,-0)) negativeZero=false;
      const next=sum+value;
      if(!Number.isFinite(next)) return next;
      error += Math.abs(sum)>=Math.abs(value) ? (sum-next)+value : (value-next)+sum;
      sum=next;
    }
    return infinite ? infinite*Infinity : negativeZero ? -0 : sum+error;
  };
}
if (!Promise.withResolvers) {
  Promise.withResolvers = function withResolvers() {
    let resolve,reject;
    const promise=new this((ok,fail)=>{resolve=ok;reject=fail;});
    return {promise,resolve,reject};
  };
}
if (!URL.parse) {
  URL.parse = (input,base)=>{
    try { return new URL(input,base); }
    catch { return null; }
  };
}
