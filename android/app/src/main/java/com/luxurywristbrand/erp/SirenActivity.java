package com.luxurywristbrand.erp;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Urgent task popup (SirenAlarm). Turns the screen on over the lock screen. No sound (Mohit, 1 Jan 2027);
 * the notification itself vibrates twice. Done marks the task done; Later = again in 20 min if not done.
 * The screen goes off by itself as usual.
 */
public final class SirenActivity extends Activity {
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private long id;
    private boolean sure=false;
    private TextView note;

    private int dp(int v){return (int)(v*getResources().getDisplayMetrics().density);}
    private Button button(String text,int bg,int fg){
        Button b=new Button(this);b.setText(text);b.setAllCaps(false);b.setTextSize(17);b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(fg);GradientDrawable d=new GradientDrawable();d.setColor(bg);d.setCornerRadius(dp(10));
        if(bg==Color.WHITE)d.setStroke(dp(2),Color.parseColor("#CBD5E1"));
        b.setBackground(d);b.setMinHeight(dp(54));
        return b;
    }

    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        if(Build.VERSION.SDK_INT>=27){setShowWhenLocked(true);setTurnScreenOn(true);}
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED|WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);

        Intent in=getIntent();
        id=in.getLongExtra("id",-1);
        int every=in.getIntExtra("every",20);
        // A rate request is closed by Approve / Reject in the ERP; the server refuses Done on it (lwb_rate_ask_siren_setup.sql).
        boolean rate=String.valueOf(in.getStringExtra("title")).startsWith("Lower rate asked: ");

        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#102947"));root.setPadding(dp(16),dp(16),dp(16),dp(16));
        LinearLayout card=new LinearLayout(this);card.setOrientation(LinearLayout.VERTICAL);card.setPadding(dp(16),dp(16),dp(16),dp(16));
        GradientDrawable cd=new GradientDrawable();cd.setColor(Color.WHITE);cd.setCornerRadius(dp(14));card.setBackground(cd);
        root.addView(card,new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView head=new TextView(this);head.setText(rate?"Rate request":"Urgent task");head.setTextSize(22);head.setTypeface(Typeface.DEFAULT_BOLD);head.setTextColor(Color.parseColor("#1A4170"));card.addView(head);
        TextView sub=new TextView(this);sub.setText("Reminder "+in.getIntExtra("count",1)+" · every "+every+" min till done");
        sub.setTextSize(13);sub.setTextColor(Color.parseColor("#64748B"));sub.setPadding(0,0,0,dp(10));card.addView(sub);
        TextView title=new TextView(this);title.setText(in.getStringExtra("title"));title.setTextSize(21);title.setTypeface(Typeface.DEFAULT_BOLD);title.setTextColor(Color.parseColor("#102947"));card.addView(title);
        String details=in.getStringExtra("details");
        if(details!=null&&!details.isEmpty()&&!"null".equals(details)){TextView d=new TextView(this);d.setText(details);d.setTextSize(14);d.setTextColor(Color.parseColor("#102947"));d.setMaxLines(4);d.setPadding(0,dp(6),0,0);card.addView(d);}
        TextView meta=new TextView(this);meta.setText((id>0?"TSK-"+id+" · ":"")+"From "+in.getStringExtra("by"));meta.setTextSize(13);meta.setTextColor(Color.parseColor("#64748B"));meta.setTypeface(Typeface.DEFAULT_BOLD);meta.setPadding(0,dp(8),0,dp(14));card.addView(meta);

        LinearLayout row=new LinearLayout(this);row.setOrientation(LinearLayout.HORIZONTAL);
        Button done=button(rate?"Approve / Reject":"Done",Color.parseColor("#FF6A13"),Color.WHITE);
        Button later=button("Later",Color.WHITE,Color.parseColor("#102947"));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1);lp.setMarginEnd(dp(8));
        if(rate)lp.weight=2;row.addView(done,lp);row.addView(later,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1));
        card.addView(row);
        Button open=new Button(this);open.setText(id>0?"Open task in ERP":"Open ERP");open.setAllCaps(false);open.setBackgroundColor(Color.TRANSPARENT);open.setTextColor(Color.parseColor("#1A4170"));if(!rate)card.addView(open);
        note=new TextView(this);note.setText("Later: shows again in "+every+" min, 9 AM - 8 PM, until "+(rate?"the rate is approved or rejected.":"it is done."));note.setTextSize(12);note.setGravity(Gravity.CENTER);note.setTextColor(Color.parseColor("#64748B"));card.addView(note);
        setContentView(root);

        done.setOnClickListener(v->{
            if(rate){openErp();return;} // not marked as seen: the ERP shows its own popup with Approve / Reject
            if(!sure){sure=true;done.setText("Tap again: Done");return;}
            done.setEnabled(false);done.setText("Saving…");
            send(id==0?"lwb_task_siren_seen":"lwb_task_update",
                id==0?json("p_id",0):json("p_id",id,"p_status","DONE","p_note","Done (from the phone popup)","p_due",JSONObject.NULL),
                "Task done.",()->{done.setEnabled(true);sure=false;done.setText("Done");});
        });
        later.setOnClickListener(v->send("lwb_task_siren_seen",json("p_id",id),"OK. It shows again in "+every+" min if not done.",null));
        open.setOnClickListener(v->{
            worker.execute(()->{try{new TrackingApi(this).rpcRaw("lwb_task_siren_seen",json("p_id",id));}catch(Exception ignored){}});
            openErp();
        });
    }

    private static JSONObject json(Object... kv){
        JSONObject o=new JSONObject();
        try{for(int i=0;i<kv.length;i+=2)o.put((String)kv[i],kv[i+1]);}catch(Exception ignored){}
        return o;
    }
    private void openErp(){
        startActivity(new Intent(this,com.google.androidbrowserhelper.trusted.LauncherActivity.class)
            .setData(Uri.parse("https://luxurywristbrand.com/tasks.html"+(id>0?"?id="+id:"")))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        close();
    }
    // Another task came while this one is open: show the new one.
    @Override protected void onNewIntent(Intent in){super.onNewIntent(in);setIntent(in);recreate();}
    private void close(){getSystemService(NotificationManager.class).cancel(SirenAlarm.NOTE);finish();}
    private void send(String rpc,JSONObject body,String ok,Runnable failed){
        worker.execute(()->{
            String err=null;
            try{new TrackingApi(this).rpcRaw(rpc,body);}catch(Exception ex){err=ex.getMessage();}
            final String e=err;
            runOnUiThread(()->{
                if(isDestroyed())return;
                if(e==null){Toast.makeText(this,ok,Toast.LENGTH_LONG).show();close();}
                else{note.setText("Could not save (no internet?). Try again or open the ERP.");if(failed!=null)failed.run();}
            });
        });
    }

    // Back does nothing: choose Done or Later.
    @Override public boolean onKeyDown(int code,android.view.KeyEvent ev){return code==android.view.KeyEvent.KEYCODE_BACK||super.onKeyDown(code,ev);}
    @Override protected void onDestroy(){worker.shutdown();super.onDestroy();}
}
