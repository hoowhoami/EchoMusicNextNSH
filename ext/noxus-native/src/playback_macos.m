// NSH presents Video with an AVPlayerLayer outside its WGSL render pass.
// Read the same item's decoded frames. Never open another asset or audio track.
#import <AppKit/AppKit.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreImage/CoreImage.h>
#import <QuartzCore/QuartzCore.h>

static AVPlayerLayer *findVideo(NSView *view, NSURL *url) {
    if ([view.layer isKindOfClass:AVPlayerLayer.class]) {
        AVPlayerLayer *layer = (AVPlayerLayer *)view.layer;
        AVAsset *asset = layer.player.currentItem.asset;
        if (layer.player.muted && [asset isKindOfClass:AVURLAsset.class] &&
            [((AVURLAsset *)asset).URL isEqual:url]) return layer;
    }
    for (NSView *child in view.subviews) {
        AVPlayerLayer *match = findVideo(child, url);
        if (match) return match;
    }
    return nil;
}

@interface NoxusBackdrop : NSObject
@property(nonatomic, weak) AVPlayerLayer *source;
@property(nonatomic, weak) AVPlayerItem *item;
@property(nonatomic, strong) AVPlayerItemVideoOutput *output;
@property(nonatomic, strong) CALayer *picture;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, strong) CIContext *context;
@property(nonatomic) BOOL busy;
@property(nonatomic) unsigned token;
@end

@implementation NoxusBackdrop
- (void)stop {
    [self.timer invalidate];
    self.timer = nil;
    [self.picture removeFromSuperlayer];
    if ([self.item.outputs containsObject:self.output]) [self.item removeOutput:self.output];
    self.output = nil;
    self.context = nil;
}
- (void)update {
    AVPlayerLayer *layer = self.source;
    AVPlayerItem *item = self.item;
    if (!layer.superlayer || !item || item != layer.player.currentItem) {
        [self stop];
        return;
    }
    if (_busy || !layer.readyForDisplay) return;
    CGRect bounds = layer.bounds;
    if (CGRectIsEmpty(bounds)) return;
    CMTime time = item.currentTime;
    if (![_output hasNewPixelBufferForItemTime:time]) return;
    CVPixelBufferRef buffer = [_output copyPixelBufferForItemTime:time itemTimeForDisplay:nil];
    if (!buffer) return;
    _busy = YES;
    CIContext *context = _context;
    CGSize size = bounds.size;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        @autoreleasepool {
            CGFloat factor = MAX(1., MAX(size.width, size.height) / 160.);
            CGFloat w = ceil(size.width / factor), h = ceil(size.height / factor);
            CIImage *image = [CIImage imageWithCVPixelBuffer:buffer];
            CGRect r = image.extent;
            CGFloat scale = MAX(w / r.size.width, h / r.size.height);
            CGAffineTransform fit = CGAffineTransformMake(scale, 0, 0, scale,
                w * .5 - CGRectGetMidX(r) * scale, h * .5 - CGRectGetMidY(r) * scale);
            CGRect crop = CGRectMake(0, 0, w, h);
            image = [[image imageByApplyingTransform:fit] imageByCroppingToRect:crop];
            image = [[image imageByClampingToExtent] imageByApplyingGaussianBlurWithSigma:8.];
            image = [image imageByApplyingFilter:@"CIColorControls" withInputParameters:@{kCIInputBrightnessKey:@(-.15)}];
            CGImageRef frame = [context createCGImage:image fromRect:crop];
            CVPixelBufferRelease(buffer);
            dispatch_async(dispatch_get_main_queue(), ^{
                self.busy = NO;
                if (frame && self.timer && self.source.superlayer) {
                    [CATransaction begin];
                    [CATransaction setDisableActions:YES];
                    self.picture.frame = self.source.frame;
                    self.picture.contents = (__bridge id)frame;
                    [CATransaction commit];
                }
                if (frame) CGImageRelease(frame);
            });
        }
    });
}
- (void)attach:(AVPlayerLayer *)layer {
    _source = layer;
    _item = layer.player.currentItem;
    _output = [[AVPlayerItemVideoOutput alloc] initWithPixelBufferAttributes:nil];
    [_item addOutput:_output];
    _picture = [CALayer layer];
    [layer.superlayer insertSublayer:_picture below:layer];
    _context = [CIContext contextWithOptions:@{kCIContextCacheIntermediates:@NO}];
    __weak NoxusBackdrop *weakSelf = self;
    _timer = [NSTimer timerWithTimeInterval:1./30. repeats:YES block:^(NSTimer *timer) {
        if (weakSelf) [weakSelf update]; else [timer invalidate];
    }];
    [NSRunLoop.mainRunLoop addTimer:_timer forMode:NSRunLoopCommonModes];
}
@end

// The playback page has one foreground clip. A late unmount for a previous
// source cannot tear down a replacement using the same signed URL.
void noxus_ktv_backdrop(unsigned token, const char *source) {
    NSString *value = [NSString stringWithUTF8String:source];
    dispatch_async(dispatch_get_main_queue(), ^{
        static NoxusBackdrop *active;
        if (!value.length && active.token != token) return;
        [active stop];
        active = nil;
        if (!value.length) return;
        NSURL *url = [NSURL URLWithString:value];
        for (NSWindow *window in NSApp.windows) {
            AVPlayerLayer *layer = findVideo(window.contentView, url);
            if (!layer) continue;
            active = [NoxusBackdrop new];
            active.token = token;
            [active attach:layer];
            break;
        }
    });
}

// Inhibit idle system sleep while audio is playing. Do not keep the display on.
void noxus_playback_activity(bool playing) {
    dispatch_async(dispatch_get_main_queue(), ^{
        static id assertion;
        NSProcessInfo *process = NSProcessInfo.processInfo;
        if (playing && !assertion) {
            assertion = [process beginActivityWithOptions:NSActivityIdleSystemSleepDisabled
                                                   reason:@"Noxus 音乐播放"];
        } else if (!playing && assertion) {
            [process endActivity:assertion];
            assertion = nil;
        }
    });
}

void noxus_set_dock_hidden(bool hidden) {
    dispatch_async(dispatch_get_main_queue(), ^{
        [NSApp setActivationPolicy:hidden ? NSApplicationActivationPolicyAccessory
                                          : NSApplicationActivationPolicyRegular];
    });
}
