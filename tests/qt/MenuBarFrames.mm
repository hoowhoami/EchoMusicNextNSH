// Exercise the same AppKit view as the status item, without creating an item.
#import "../../ext/noxus-native/src/system_macos.m"
#include <algorithm>
#include <cmath>
#include <vector>
#include "MenuReference.h"

int main() {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
        NoxusLyricItem *view=[[NoxusLyricItem alloc] initWithFrame:NSMakeRect(0,0,280,24)];
        NSDictionary *data=@{@"line":@"probe",@"primary":@"横向 abc 进度",
            @"fontSize":@13,@"fontWeight":@500,@"maxWidth":@280,@"scrolling":@YES,
            @"words":@[@{@"text":@"横向 ",@"time":@0.2,@"duration":@0.43},
                       @{@"text":@"abc ",@"time":@0.78,@"duration":@0.16},
                       @{@"text":@"进度",@"time":@1.2,@"duration":@1.75}]};
        [view apply:@{@"content":data,@"time":@0,@"rate":@0}];
        // Shape once for Next's span inputs. Word positions are in milliseconds there.
        CTLineRef line=makeStatusLine(textLine(data,13,NO),4096);
        CachedLine reference;
        reference.width=ceil(CTLineGetTypographicBounds(line,NULL,NULL,NULL));
        NSUInteger start=0;
        for (NSDictionary *word in data[@"words"]) {
            NSUInteger end=start+[word[@"text"] length];
            reference.spans.push_back({CTLineGetOffsetForStringIndex(line,start,NULL),
                                       CTLineGetOffsetForStringIndex(line,end,NULL),
                                       [word[@"time"] doubleValue]*1000,
                                       [word[@"duration"] doubleValue]*1000});
            start=end;
        }
        CFRelease(line);
        for (int hz : {60,120}) {
            double worst=0;
            for (int frame=0;frame<=hz*12;frame++) {
                int ms=lround(frame*1000./hz);
                // Include reverse seeks and a second forward pass.
                int position=ms<4000?ms:ms<8000?8000-ms:ms-8000;
                worst=std::max(worst,std::abs(wordCursor(reference,position)-
                                             [view cursorAt:position/1000.]));
                for (double overflow : {12.,28.,87.5,314.})
                    worst=std::max(worst,std::abs(referenceShift(overflow,ms)-
                                                  shifted(overflow,ms/1000.)));
            }
            printf("AppKit %d Hz, %d samples, max cursor/scroll error %.12g pt\n",hz,hz*12+1,worst);
            if (!std::isfinite(worst) || worst>1.e-6) return 1;
        }
        [view stop];
    }
    return 0;
}
