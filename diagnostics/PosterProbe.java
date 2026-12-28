package org.probe.poster;
import android.app.Activity;
import android.graphics.*;
import android.widget.*;
import android.os.*;
import android.util.Log;
import android.net.Uri;
import com.caverock.androidsvg.SVG;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class PosterProbe extends Activity {
  static String root="https://141-145-215-202.nip.io";
  static long now(){return SystemClock.elapsedRealtime();}
  static void log(String x){Log.i("PosterProbe",x);}
  ExecutorService pool=Executors.newFixedThreadPool(4);
  GridLayout grid;
  public void onCreate(Bundle b){
    super.onCreate(b);
    grid=new GridLayout(this); grid.setColumnCount(2);setContentView(grid);
    new Thread(()->{
      log("API="+Build.VERSION.SDK_INT+" "+Build.MODEL);

      try{android.net.http.HttpResponseCache.install(new File(getCacheDir(),"http"),64L*1024*1024);}catch(Exception e){log("ERROR "+e);}
      for(String region:"movies series-v2 fr us tr global series".split(" ")){
        try{probe(region);}catch(Exception e){log(region+" ERROR "+e);}
      }
      log("hits="+android.net.http.HttpResponseCache.getInstalled().getHitCount());
      pool.shutdown();try{log("revision="+json("/_oracle/health").getString("gitSha"));}catch(Exception ignored){} log("PROBE_DONE");
    }).start();
  }
  byte[] get(String u) throws Exception{
    URL url=new URL(u);
    if(!url.getProtocol().equals("https"))throw new IOException("scheme");
    HttpURLConnection c=(HttpURLConnection)url.openConnection();
    c.setConnectTimeout(6000); c.setReadTimeout(15000);
    try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
      byte[] buf=new byte[16384];int n;
      while((n=in.read(buf))!=-1){out.write(buf,0,n);if(out.size()>24000000)throw new IOException("size");}
      return out.toByteArray();
    }finally{c.disconnect();}
  }
  JSONObject json(String path)throws Exception{return new JSONObject(new String(get(root+path),"UTF-8"));}
  void probe(String region)throws Exception{
    long start=now();
    JSONArray list=json("/"+region+"/manifest.json").getJSONArray("catalogs");
    String month=new java.text.SimpleDateFormat("yyyy-MM",Locale.US).format(new Date());
    log(region+" manifestMs="+(now()-start)+" catalogs="+list.length()+" month="+month);
    List<JSONObject> options=new ArrayList<>();
    for(int i=0;i<list.length();i++){
      JSONObject o=list.getJSONObject(i);String id=o.getString("id");
      if(id.contains(month))options.add(o);
    }
    options.sort(Comparator.comparingInt(o->{String id=o.optString("id");return id.contains("all-all")?-3:id.contains("netflix")?-2:id.contains("anime")?-1:0;}));
    if(options.isEmpty()) for(int i=0;i<Math.min(3,list.length());i++)options.add(list.getJSONObject(i));
    for(int i=0;i<Math.min(3,options.size());i++){
      JSONObject o=options.get(i);
      String path="/"+region+"/catalog/"+o.getString("type")+"/"+Uri.encode(o.getString("id"))+".json";
      long t=now();JSONArray metas=json(path).getJSONArray("metas");
      log(path+" catalogMs="+(now()-t)+" count="+metas.length());
      if(metas.length()==0)continue;
      render(region,metas,false,t);
      render(region,metas,true,now());
      render(region,metas,true,now());
      render(region,metas,false,now());
      render(region+"-cached",metas,false,now());
      render(region+"-cached",metas,true,now());
      return;
    }
  }
  void render(String region,JSONArray metas,boolean vector,long t)throws Exception{
    String label=region+(vector?" V4":" native");
    runOnUiThread(()->grid.removeAllViews());
    java.util.concurrent.atomic.AtomicInteger good=new java.util.concurrent.atomic.AtomicInteger();
    long start=now();List<Future<?>> tasks=new ArrayList<>();
    for(int i=0;i<Math.min(6,metas.length());i++){
      JSONObject m=metas.getJSONObject(i);
      String u=vector?root+"/design-meta/art/"+m.optString("type")+"/"+Uri.encode(m.optString("id"))+"/landscape.svg?v=oracle-vector-v4-film-details":m.optString("poster");
      
      tasks.add(pool.submit(()->{
        try{
          long a=now();byte[] bytes=get(u);long b=now();
          Bitmap pic=Bitmap.createBitmap(480,270,Bitmap.Config.ARGB_8888);
          Canvas canvas=new Canvas(pic);
          if(vector||new String(bytes,0,Math.min(250,bytes.length),"UTF-8").contains("<svg")){
            SVG svg=SVG.getFromInputStream(new ByteArrayInputStream(bytes));svg.setDocumentWidth(480);svg.setDocumentHeight(270);svg.renderToCanvas(canvas);
          }else{
            Bitmap src=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
            if(src==null)throw new IOException("bitmap");
            canvas.drawBitmap(src,null,new Rect(0,0,480,270),null);
          }
          long d=now();CountDownLatch shown=new CountDownLatch(1);
          runOnUiThread(()->{
            ImageView view=new ImageView(this);view.setImageBitmap(pic);grid.addView(view,480,270);
            view.postOnAnimation(()->view.postOnAnimation(shown::countDown));
          });
          boolean ok=shown.await(3,TimeUnit.SECONDS);
          if(ok)good.incrementAndGet();
          log(label+" "+Uri.parse(u).getHost()+" bytes="+bytes.length+" net="+(b-a)+" decode="+(d-b)+" frame="+(now()-start)+" ok="+ok);
        }catch(Exception e){log(label+" failed "+e.getClass().getSimpleName()+" "+Uri.parse(u).getHost()+" id="+m.optString("id"));}
      }));
    }
    for(Future<?> f:tasks)f.get();
    long elapsed=now()-start;
    log(label+" batchMs="+elapsed+" totalMs="+(now()-t)+" pass="+(good.get()==6 && elapsed<500)+" count="+good.get());
  }
}
