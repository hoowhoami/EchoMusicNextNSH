#import <AppKit/AppKit.h>
#import <CoreText/CoreText.h>
#import <QuartzCore/QuartzCore.h>
typedef void (*NoxusAction)(int);

// NSH reserves this chord for Miniaturize. Only the active app's own
// playback windows participate, never text editing or another application.
void noxus_command_m(bool enabled, NoxusAction send) {
    dispatch_async(dispatch_get_main_queue(), ^{
        static id monitor;
        if (monitor) [NSEvent removeMonitor:monitor];
        monitor = nil;
        if (!enabled) return;
        monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent *(NSEvent *e) {
            NSEventModifierFlags flags = e.modifierFlags & (NSEventModifierFlagCommand |
                NSEventModifierFlagControl | NSEventModifierFlagOption | NSEventModifierFlagShift);
            if (flags != NSEventModifierFlagCommand || ![e.charactersIgnoringModifiers.lowercaseString isEqual:@"m"]
                || !e.window.isKeyWindow || [e.window.firstResponder isKindOfClass:NSTextView.class]
                || !([e.window.title isEqual:@"Noxus"] || [e.window.title isEqual:@"Mini"])) return e;
            if (!e.isARepeat) send(15);
            return nil;
        }];
    });
}
void noxus_mount_wall(const unsigned char *buf, size_t len, double x, double y, double w, double h) {
    NSString *title = [[NSString alloc] initWithBytes:buf length:len encoding:NSUTF8StringEncoding];
    dispatch_async(dispatch_get_main_queue(), ^{
        for (NSWindow *panel in NSApp.windows) {
            if (![panel.title isEqual:title]) continue;
            panel.ignoresMouseEvents = YES;
            panel.hasShadow = NO;
            panel.hidesOnDeactivate = NO;
            panel.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces |
                NSWindowCollectionBehaviorStationary | NSWindowCollectionBehaviorIgnoresCycle;
            panel.level = CGWindowLevelForKey(kCGDesktopIconWindowLevelKey)-1;
            [panel setFrame:NSMakeRect(x,NSMaxY(NSScreen.screens.firstObject.frame)-y-h,w,h) display:YES];
            if (panel.visible) [panel orderFrontRegardless];
        }
    });
}

static NSColor *tone(NSString *hex, NSColor *fallback) {
    if (![hex isKindOfClass:NSString.class] || hex.length != 7) return fallback;
    unsigned v = 0;
    if (![[NSScanner scannerWithString:[hex substringFromIndex:1]] scanHexInt:&v]) return fallback;
    return [NSColor colorWithSRGBRed:((v>>16)&255)/255. green:((v>>8)&255)/255. blue:(v&255)/255. alpha:1];
}
static NSFont *face(NSDictionary *s, CGFloat size) {
    NSInteger weight = [s[@"fontWeight"] integerValue];
    NSFont *font = [NSFont fontWithName:s[@"family"] ?: @"" size:size];
    if (font) {
        NSFont *matched=[NSFontManager.sharedFontManager fontWithFamily:font.familyName
            traits:weight>=600?NSBoldFontMask:0 weight:weight>=700?9:weight>=600?8:weight>=500?6:5 size:size];
        return matched ?: font;
    }
    return [NSFont systemFontOfSize:size weight:weight>=700 ? NSFontWeightBold :
        weight>=600 ? NSFontWeightSemibold : weight>=500 ? NSFontWeightMedium : NSFontWeightRegular];
}
static NSAttributedString *textLine(NSDictionary *s, CGFloat size, BOOL secondary) {
    NSString *text=s[secondary?@"secondary":@"primary"] ?: @"";
    BOOL sub=secondary || [s[@"subOnly"] boolValue];
    NSColor *subInk=tone(s[@"subInk"],[NSColor.labelColor colorWithAlphaComponent:.8]);
    NSFont *small=face(s,size*.8);
    NSMutableAttributedString *result=[[NSMutableAttributedString alloc] initWithString:text attributes:@{
        NSFontAttributeName:secondary?small:face(s,size),
        NSForegroundColorAttributeName:sub?subInk:tone(s[@"ink"],NSColor.labelColor)
    }];
    if (!secondary && [s[@"displayMode"] intValue]==2 && [s[@"secondary"] length]) {
        NSRange tail=NSMakeRange(text.length-[s[@"secondary"] length],[s[@"secondary"] length]);
        [result addAttributes:@{NSFontAttributeName:small,NSForegroundColorAttributeName:subInk} range:tail];
    }
    if (!secondary) {
        NSUInteger pos=0;
        for (NSDictionary *r in s[@"ruby"]) {
            NSUInteger n=[r[@"text"] length];
            if (pos+n>text.length) break;
            CTRubyAnnotationRef anno=CTRubyAnnotationCreateWithAttributes(kCTRubyAlignmentAuto,
                kCTRubyOverhangAuto,kCTRubyPositionBefore,(__bridge CFStringRef)r[@"ruby"],
                (__bridge CFDictionaryRef)@{(__bridge NSString *)kCTRubyAnnotationSizeFactorAttributeName:@.8});
            if (anno) {
                [result addAttribute:(__bridge NSString *)kCTRubyAnnotationAttributeName value:(__bridge id)anno range:NSMakeRange(pos,n)];
                CFRelease(anno);
            }
            pos+=n;
        }
    }
    return result;
}
static CTLineRef makeStatusLine(NSAttributedString *value,CGFloat limit) {
    CTLineRef line=CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)value);
    if (value.length && CTLineGetTypographicBounds(line,NULL,NULL,NULL)>limit) {
        NSAttributedString *dots=[[NSAttributedString alloc] initWithString:@"…" attributes:[value attributesAtIndex:0 effectiveRange:NULL]];
        CTLineRef ellipsis=CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)dots);
        CTLineRef shortLine=CTLineCreateTruncatedLine(line,limit,kCTLineTruncationEnd,ellipsis);
        CFRelease(ellipsis);
        if (shortLine) { CFRelease(line); return shortLine; }
    }
    return line;
}
static CGRect inkBounds(CTLineRef line) {
    CGRect ink=CTLineGetBoundsWithOptions(line,kCTLineBoundsUseGlyphPathBounds);
    return CGRectIsEmpty(ink)?CTLineGetBoundsWithOptions(line,kCTLineBoundsExcludeTypographicLeading):ink;
}
static CGFloat sampleHeight(NSDictionary *style,CGFloat size) {
    NSAttributedString *sample=[[NSAttributedString alloc] initWithString:@"国한Agjp"
        attributes:@{NSFontAttributeName:face(style,size)}];
    CTLineRef line=CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)sample);
    CGFloat height=inkBounds(line).size.height;
    CFRelease(line);
    return height;
}
static CGFloat pixel(CGFloat value,CGFloat scale) {
    return round(value*scale)/scale;
}
static CGFloat shifted(CGFloat overflow, double age) {
    if (overflow<=0) return 0;
    double leg=overflow/28., phase=fmod(MAX(0.,age-1.5),2*leg+3.);
    return MIN(overflow,MAX(0.,MIN(phase,2*leg+1.5-phase)*28.));
}

@interface NoxusLyricItem : NSView {
    NSTrackingArea *tracking;
    NSDictionary *data;
    BOOL hover;
    CTLineRef rows[2];
    CGFloat widths[2],centers[2];
    double ageStart,observed,clock,rate;
    NSTimer *timer;
    NSArray<NSButton *> *controls;
}
@property (nonatomic) NoxusAction send;
-(void)apply:(NSDictionary *)value;
-(void)stop;
@end
@implementation NoxusLyricItem
-(instancetype)initWithFrame:(NSRect)rect {
    if ((self=[super initWithFrame:rect])) {
        NSMutableArray *list=[NSMutableArray array];
        for (int i=0;i<6;i++) {
            NSButton *b=[NSButton buttonWithImage:[NSImage imageWithSystemSymbolName:@"music.note" accessibilityDescription:nil] target:self action:@selector(press:)];
            b.bordered=NO; b.imagePosition=NSImageOnly; b.tag=i;
            [list addObject:b]; [self addSubview:b];
        }
        controls=list;
    }
    return self;
}
-(void)stop { [timer invalidate]; timer=nil; }
-(void)dealloc { for(int i=0;i<2;i++) if(rows[i]) CFRelease(rows[i]); }
-(void)updateTrackingAreas {
    [super updateTrackingAreas];
    if(tracking)[self removeTrackingArea:tracking];
    tracking=[[NSTrackingArea alloc] initWithRect:NSZeroRect options:NSTrackingInVisibleRect|NSTrackingMouseEnteredAndExited|NSTrackingActiveAlways owner:self userInfo:nil];
    [self addTrackingArea:tracking];
}
-(void)mouseEntered:(NSEvent *)event { hover=YES; [self layoutButtons]; }
-(void)mouseExited:(NSEvent *)event { hover=NO; [self layoutButtons]; }
-(void)press:(id)sender { if(self.send)self.send((int)[sender tag]); }
// Custom status-item tracking can end without delivering mouseUp. Resolve the
// target once at press, retaining NSButton actions for keyboard accessibility.
-(NSView *)hitTest:(NSPoint)point {
    return [super hitTest:point] ? self : nil;
}
-(void)mouseDown:(NSEvent *)event {
    if(event.modifierFlags & NSEventModifierFlagControl) {
        [self rightMouseDown:event];
        return;
    }
    NSPoint point=[self convertPoint:[self.window convertPointFromScreen:NSEvent.mouseLocation] fromView:nil];
    if(!NSPointInRect(point,self.bounds))point=[self convertPoint:event.locationInWindow fromView:nil];
    for(NSButton *button in controls) {
        if(!button.hidden && button.enabled && NSPointInRect(point,button.frame)){
            [self press:button];
            return;
        }
    }
}
-(void)rightMouseDown:(NSEvent *)event {
    [NSMenu popUpContextMenu:[self menuForEvent:event] withEvent:event forView:self];
    hover=NO;
    [self layoutButtons];
}
-(void)keyDown:(NSEvent *)event {
    if(event.keyCode==53) { hover=NO; [self layoutButtons]; }
    else [super keyDown:event];
}
-(NSArray *)labels {
    NSArray *modes=@[@"列表循环",@"单曲循环",@"随机播放",@"顺序播放"];
    return @[modes[[data[@"mode"] intValue]&3],@"上一首",[data[@"playing"] boolValue]?@"暂停":@"播放",@"下一首",
             [data[@"favorite"] boolValue]?@"取消收藏":@"收藏",@"显示主窗口",
             @"菜单栏歌词设置",@"关闭菜单栏歌词",@"桌面歌词",@"桌面歌词设置",@"退出程序",
             [data[@"locked"] boolValue]?@"解锁桌面歌词":@"锁定桌面歌词"];
}
-(NSMenu *)menuForEvent:(NSEvent *)event {
    NSMenu *menu=[NSMenu new];
    menu.autoenablesItems=NO;
    NSArray *titles=[self labels];
    BOOL tray=[self convertPoint:event.locationInWindow fromView:nil].x>=self.bounds.size.width-24;
    for (NSUInteger i=0;i<titles.count;i++) {
        if(i<5&&!tray&&self.bounds.size.width>=128)continue;
        if(i>=8&&!tray)break;
        if(i==11&&![data[@"desktop"] boolValue])continue;
        if(i==5&&menu.numberOfItems)[menu addItem:NSMenuItem.separatorItem];
        NSMenuItem *entry=[menu addItemWithTitle:titles[i] action:@selector(press:) keyEquivalent:@""];
        entry.tag=i;entry.target=self;
        entry.enabled=i>=5 || [data[@"track"] boolValue];
        if(i==8)entry.state=[data[@"desktop"] boolValue]?NSControlStateValueOn:NSControlStateValueOff;
    }
    return menu;
}
-(void)layoutButtons {
    CGFloat w=self.bounds.size.width-24,h=self.bounds.size.height,bar=MIN(180,w-8);
    BOOL compact=w<100;
    for(int i=0;i<5;i++){
        NSButton *b=controls[i];
        b.hidden=!hover||![data[@"track"] boolValue]||(compact&&i!=2);
        b.frame=compact?NSMakeRect(4,0,w-8,h):NSMakeRect((w-bar)/2+i*bar/5,0,bar/5,h);
    }
    controls[5].frame=NSMakeRect(w,0,24,h);
    self.needsDisplay=YES;
}
-(void)rebuild {
    CGFloat h=self.bounds.size.height, size=MIN([data[@"fontSize"] doubleValue],h-4);
    BOOL two=[data[@"displayMode"] intValue]==3 && [data[@"secondary"] length];
    CGFloat limit=[data[@"scrolling"] boolValue]?4096:self.bounds.size.width-36;
    CGFloat a=0,b=0;
    do {
        for(int i=0;i<2;i++){
            if(rows[i])CFRelease(rows[i]);
            rows[i]=(i==0||two)?makeStatusLine(textLine(data,size,i==1),limit):NULL;
            widths[i]=rows[i]?ceil(CTLineGetTypographicBounds(rows[i],NULL,NULL,NULL)):0;
        }
        a=inkBounds(rows[0]).size.height;
        b=two?inkBounds(rows[1]).size.height:0;
        if(size<=8 || (!two&&![data[@"ruby"] count]))break;
        CGFloat required=MAX(a,sampleHeight(data,size));
        if(two)required+=2+MAX(b,sampleHeight(data,size*.8));
        if(required<=h-2)break;
        size-=.25;
    }while(YES);
    centers[0]=two?(h+b+2)/2:h/2;
    centers[1]=(h-a-2)/2;
    BOOL playing=[data[@"playing"] boolValue];
    NSArray *modes=@[@"repeat",@"repeat.1",@"shuffle",@"arrow.right"];
    NSArray *icons=@[modes[[data[@"mode"] intValue]&3],@"backward.end.fill",playing?@"pause.fill":@"play.fill",
        @"forward.end.fill",[data[@"favorite"] boolValue]?@"heart.fill":@"heart",@"music.note"];
    NSArray *titles=[self labels];
    for(int i=0;i<6;i++){
        NSImage *icon=[NSImage imageWithSystemSymbolName:icons[i] accessibilityDescription:titles[i]];
        controls[i].image=[icon imageWithSymbolConfiguration:[NSImageSymbolConfiguration
            configurationWithPointSize:12 weight:NSFontWeightMedium]];
        controls[i].toolTip=titles[i];
        controls[i].contentTintColor=i==4&&[data[@"favorite"] boolValue]?NSColor.systemRedColor:NSColor.labelColor;
        controls[i].accessibilityLabel=titles[i];
    }
    self.accessibilityLabel=data[@"primary"];
    [self layoutButtons];
}
-(void)viewDidChangeEffectiveAppearance {
    [super viewDidChangeEffectiveAppearance];
    if(data)[self rebuild];
}
-(void)apply:(NSDictionary *)value {
    observed=CACurrentMediaTime();
    clock=[value[@"time"] doubleValue];rate=[value[@"rate"] doubleValue];
    NSDictionary *content=value[@"content"];
    if(![data[@"line"] isEqual:content[@"line"]])ageStart=observed;
    if(![data isEqual:content]){
        data=content;
        CGFloat limit=self.window.screen.frame.size.width;
        CGFloat width=MIN([data[@"maxWidth"] doubleValue],limit>0?MAX(128,limit-32):800);
        if(fabs(self.bounds.size.width-width)>.25)
            [self setFrameSize:NSMakeSize(width,self.bounds.size.height)];
        [self rebuild];
    }
    BOOL running=rate>0&&([data[@"words"] count]||([data[@"scrolling"] boolValue]&&[data[@"motion"] boolValue]&&MAX(widths[0],widths[1])>self.bounds.size.width-36));
    if(!running)[self stop];
    if(running&&!timer){
        __weak NoxusLyricItem *weakSelf=self;
        timer=[NSTimer timerWithTimeInterval:.1 repeats:YES block:^(NSTimer *unused){
            (void)unused;
            NoxusLyricItem *owner=weakSelf;
            if(owner&&!owner->hover)owner.needsDisplay=YES;
        }];
        [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes];
    }
    self.needsDisplay=YES;
}
-(CGFloat)cursorAt:(double)time {
    NSUInteger start=0;
    CGFloat cursor=0;
    for(NSDictionary *word in data[@"words"]){
        double from=[word[@"time"] doubleValue];
        if(time<from)return cursor;
        NSUInteger end=start+[word[@"text"] length];
        CGFloat left=CTLineGetOffsetForStringIndex(rows[0],start,NULL);
        CGFloat right=CTLineGetOffsetForStringIndex(rows[0],end,NULL);
        CGFloat p=MAX(0,MIN(1,(time-from)/MAX(.001,[word[@"duration"] doubleValue])));
        cursor=left+(right-left)*p;
        if(p<1)return cursor;
        start=end;
    }
    return widths[0];
}
-(void)drawRect:(NSRect)dirty {
    if(!data||(hover&&[data[@"track"] boolValue]))return;
    CGContextRef ctx=NSGraphicsContext.currentContext.CGContext;
    double now=CACurrentMediaTime();
    CGFloat cursor=[self cursorAt:clock+MIN(1,now-observed)*rate];
    CGFloat available=self.bounds.size.width-36;
    BOOL timed=[data[@"words"] count]>0;
    for(int i=0;i<2&&rows[i];i++){
        CGFloat overflow=widths[i]-available;
        CGFloat shift=0;
        if(overflow>0&&[data[@"scrolling"] boolValue]&&[data[@"motion"] boolValue]){
            CGFloat focus=i?cursor*widths[i]/MAX(1,widths[0]):cursor;
            shift=timed?MIN(overflow,MAX(0,focus-available/2)):rate>0?shifted(overflow,now-ageStart):0;
        }
        CGFloat scale=self.window.backingScaleFactor ?: 2.;
        CGFloat x=6+pixel(overflow<0?-overflow/2:-shift,scale);
        CGRect ink=inkBounds(rows[i]);
        CGFloat height=rows[1]?ceil(ink.size.height*scale)/scale+2:self.bounds.size.height;
        CGFloat y=pixel(centers[i]-height/2,scale)+pixel(height/2-CGRectGetMidY(ink),scale);
        CGContextSaveGState(ctx);
        CGContextClipToRect(ctx,CGRectMake(6,0,available,self.bounds.size.height));
        CGContextSetTextMatrix(ctx,CGAffineTransformIdentity);
        CGContextSetAlpha(ctx,[data[@"alpha"] doubleValue]);
        CGContextBeginTransparencyLayer(ctx,NULL);
        BOOL progress=!i&&timed&&[data[@"wordByWord"] boolValue];
        CGContextSetTextPosition(ctx,x,y);
        CGContextSetAlpha(ctx,progress?.35:1.);
        CTLineDraw(rows[i],ctx);
        if(progress&&cursor>0){
            CGContextClipToRect(ctx,CGRectMake(x,0,pixel(cursor,scale),self.bounds.size.height));
            CGContextSetTextPosition(ctx,x,y);
            CGContextSetAlpha(ctx,1);
            CTLineDraw(rows[i],ctx);
        }
        CGContextEndTransparencyLayer(ctx);
        CGContextRestoreGState(ctx);
    }
}
@end

void noxus_status(const unsigned char *buf,size_t len,NoxusAction action) {
    NSData *bytes=[NSData dataWithBytes:buf length:len];
    dispatch_async(dispatch_get_main_queue(), ^{
        static NSStatusItem *item;
        static NoxusLyricItem *view;
        NSDictionary *value=len?[NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL]:nil;
        if (!value) {
            [view stop];
            if(item)[NSStatusBar.systemStatusBar removeStatusItem:item];
            view=nil;item=nil;
            return;
        }
        if(!item){
            item=[NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
            view=[[NoxusLyricItem alloc] initWithFrame:NSMakeRect(0,0,280,NSStatusBar.systemStatusBar.thickness)];
            view.send=action;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
            item.view=view;
#pragma clang diagnostic pop
        }
        [view apply:value];
    });
}

#import <CoreWLAN/CoreWLAN.h>
// Consult only the SSID macOS already allows this process to read.
char *noxus_network_name(void) {
    @autoreleasepool {
        NSString *name = [CWWiFiClient sharedWiFiClient].interface.ssid;
        return name.length ? strdup(name.UTF8String) : NULL;
    }
}
