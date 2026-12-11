(function (scope)
{
    "use strict";

    class LiveRefresh
    {
        constructor({capture,canCapture,interval=1000,onChange=()=>{},schedule=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id),now=()=>performance.now()})
        {
            this.capture=capture;
            this.canCapture=canCapture;
            this.onChange=onChange;
            this.schedule=schedule;
            this.cancel=cancel;
            this.now=now;
            this.interval=interval;
            this.running=false;
            this.inFlight=false;
            this.timer=null;
        }
    
        start()
        {
            if(this.running)return;
            this.running=true;
            this.onChange(true);
            if(!this.inFlight)this.queue(0);
        }
    
        stop(reason="Paused")
        {
            if(this.timer!==null)
            {
                this.cancel(this.timer);
                this.timer=null;
            }
            if(!this.running)return;
            this.running=false;
            this.onChange(false,reason);
        }
    
        setInterval(milliseconds)
        {
            if(!Number.isFinite(milliseconds)||milliseconds<250||milliseconds>10000)
            {
                throw new RangeError("Invalid live refresh interval");
            }
            this.interval=milliseconds;
        }
    
        queue(delay)
        {
            if(!this.running||this.timer!==null)return;
            this.timer=this.schedule(()=>
            {
                this.timer=null;
                return this.tick();
            },delay);
        }
    
        async tick()
        {
            if(!this.running||this.inFlight)return;
            if(!this.canCapture())
            {
                this.queue(100);
                return;
            }
    
            this.inFlight=true;
            const started=this.now();
            try
            {
                if(await this.capture()===false)this.stop("Capture failed");
            }
            catch(error)
            {
                this.stop("Capture failed: "+error.message);
            }
            finally
            {
                this.inFlight=false;
                // Keep a short idle window for user commands, even at maximum speed.
                if(this.running)this.queue(Math.max(100,this.interval-(this.now()-started)));
            }
        }
    }

    scope.LiveRefresh=LiveRefresh;
})(globalThis.OSCILLOSCOPE);
