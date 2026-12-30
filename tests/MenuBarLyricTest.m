// Render the real AppKit view in memory, without installing an NSStatusItem.
#import "../ext/noxus-native/src/system_macos.m"
#import <assert.h>

static int chosen = -1;
static void selectAction(int command) { chosen=command; }
static void snapshot(NoxusLyricItem *view, NSString *path) {
    NSRect rect=view.bounds;
    NSBitmapImageRep *bitmap=[[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
        pixelsWide:rect.size.width*2 pixelsHigh:rect.size.height*2 bitsPerSample:8
        samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:32];
    bitmap.size=rect.size;
    NSGraphicsContext *ctx=[NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext=ctx;
    [[NSColor colorWithWhite:.94 alpha:1] setFill];
    NSRectFill(rect);
    [view displayRectIgnoringOpacity:rect inContext:ctx];
    [NSGraphicsContext restoreGraphicsState];
    NSData *bytes=[bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
    assert([bytes writeToFile:path atomically:YES]);
    int ink=0;
    for(int y=0;y<bitmap.pixelsHigh;y++)for(int x=0;x<bitmap.pixelsWide-48;x++){
        if([bitmap colorAtX:x y:y].redComponent<.85) ink++;
    }
    assert(ink>40);
}
int main(int argc,const char **argv) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
        NSApp.appearance=[NSAppearance appearanceNamed:NSAppearanceNameAqua];
        assert(argc==2);
        NSString *folder=[NSString stringWithUTF8String:argv[1]];
        NoxusLyricItem *view=[[NoxusLyricItem alloc] initWithFrame:NSMakeRect(0,0,280,24)];
        view.send=selectAction;
        NSMutableDictionary *content=[@{@"line":@"test",@"primary":@"星河与晚风",@"secondary":@"An evening breeze",
            @"ink":@"#163466",@"subInk":@"#204b39",@"alpha":@1,@"maxWidth":@280,@"displayMode":@3,
            @"fontSize":@13,@"fontWeight":@500,@"track":@YES,@"wordByWord":@YES,
            @"words":@[@{@"text":@"星河",@"time":@0,@"duration":@1},
                       @{@"text":@"与晚风",@"time":@1,@"duration":@2}]} mutableCopy];
        void (^apply)(void)=^{[view apply:@{@"content":[content copy],@"time":@1.5,@"rate":@0}];};
        apply();
        assert([view cursorAt:0]==0);
        assert([view cursorAt:1]>0 && [view cursorAt:1]<[view cursorAt:1.5]);
        assert([view cursorAt:3]==[view cursorAt:4]);
        for(int i=0;i<=120;i++) {
            double s=i/30.;
            double expected=s<1.5?0:s<2.5?(s-1.5)*28:28;
            assert(fabs(shifted(28,s)-expected)<1e-6);
        }
        assert(shifted(28,4.5)==14 && shifted(28,5.5)==0);
        snapshot(view,[folder stringByAppendingString:@"/menu-two.png"]);
        content[@"displayMode"]=@2;
        content[@"primary"]=@"星河与晚风 · An evening breeze";
        apply();
        snapshot(view,[folder stringByAppendingString:@"/menu-inline.png"]);
        content[@"primary"]=@"星河与晚风";content[@"secondary"]=@"";
        content[@"ruby"]=@[@{@"text":@"星河",@"ruby":@"xing he"},@{@"text":@"与晚风",@"ruby":@"yu wan feng"}];
        apply();
        snapshot(view,[folder stringByAppendingString:@"/menu-ruby.png"]);
        NSEvent *mouse=[NSEvent mouseEventWithType:NSEventTypeMouseMoved location:NSMakePoint(3,3)
            modifierFlags:0 timestamp:0 windowNumber:0 context:nil eventNumber:0 clickCount:0 pressure:0];
        [view mouseEntered:mouse];
        for(NSButton *button in view.subviews) {
            assert(!button.hidden);
            [button performClick:nil];
            assert(chosen==button.tag);
        }
        snapshot(view,[folder stringByAppendingString:@"/menu-hover.png"]);
        [view mouseExited:mouse];
        assert(view.subviews.firstObject.hidden);
        content[@"maxWidth"]=@128;
        apply();
        assert(view.frame.size.width==128);
        assert([view menuForEvent:mouse].numberOfItems>=3);
        [view stop];
        puts("AppKit menu lyrics offscreen checks passed");
    }
}
