package com.luxurywristbrand.erp;

import android.content.Context;
import android.graphics.Outline;
import android.util.AttributeSet;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.widget.ImageView;

/** Photo that takes the free height only (never its own full height), with round bottom corners. */
public final class PhotoView extends ImageView {
    public PhotoView(Context c,AttributeSet a){
        super(c,a);
        final int r=(int)(20*getResources().getDisplayMetrics().density);
        setOutlineProvider(new ViewOutlineProvider(){
            @Override public void getOutline(View v,Outline o){o.setRoundRect(0,-r,v.getWidth(),v.getHeight(),r);}
        });
        setClipToOutline(getMinimumHeight()>0); // home photo; the login header stays square
    }
    @Override protected void onMeasure(int w,int h){
        setMeasuredDimension(getDefaultSize(getSuggestedMinimumWidth(),w),
            MeasureSpec.getMode(h)==MeasureSpec.EXACTLY?MeasureSpec.getSize(h):getMinimumHeight());
    }
}
