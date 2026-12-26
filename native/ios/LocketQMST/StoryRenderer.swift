import UIKit

enum StoryTheme: Int, CaseIterable {
    case sun, night, rose
    var title: String {
        switch self { case .sun: return "Nắng"; case .night: return "Đêm"; case .rose: return "Hồng" }
    }
    fileprivate var palette: (top:UIColor, bottom:UIColor, ink:UIColor, accent:UIColor) {
        func rgb(_ hex:Int) -> UIColor {
            UIColor(red:CGFloat(hex >> 16)/255, green:CGFloat((hex >> 8) & 255)/255, blue:CGFloat(hex & 255)/255, alpha:1)
        }
        switch self {
        case .sun: return (rgb(0xfff2cf),rgb(0xffb56b),rgb(0x602f18),rgb(0xd85918))
        case .night: return (rgb(0x101333),rgb(0x504187),rgb(0xfff1da),rgb(0xffd580))
        case .rose: return (rgb(0xffe7ec),rgb(0xf6a8c0),rgb(0x67233c),rgb(0xc1235c))
        }
    }
}

enum StoryRenderer {
    private static func frames(_ count:Int) -> [CGRect] {
        switch count {
        case 1: return [CGRect(x:60,y:380,width:960,height:1200)]
        case 2: return [CGRect(x:60,y:380,width:960,height:592),CGRect(x:60,y:988,width:960,height:592)]
        case 3: return [CGRect(x:60,y:380,width:960,height:712),CGRect(x:60,y:1108,width:472,height:472),CGRect(x:548,y:1108,width:472,height:472)]
        case 4: return [
            CGRect(x:60, y:380, width:472, height:592),
            CGRect(x:548, y:380, width:472, height:592),
            CGRect(x:60, y:988, width:472, height:592),
            CGRect(x:548, y:988, width:472, height:592)
        ]
        default: preconditionFailure("Chọn từ 1 đến 4 ảnh.")
        }
    }

    // Render once at 1x so the share sheet receives the exact full-size preview on every display.
    static func render(images:[UIImage], title:String, theme:StoryTheme) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1; format.opaque = true; format.preferredRange = .standard
        let size = CGSize(width:1080,height:1920)
        let palette = theme.palette
        return UIGraphicsImageRenderer(size:size,format:format).image { renderer in
            let ctx = renderer.cgContext
            let colors = [palette.top.cgColor,palette.bottom.cgColor] as CFArray
            let gradient = CGGradient(colorsSpace:CGColorSpaceCreateDeviceRGB(),colors:colors,locations:nil)!
            ctx.drawLinearGradient(gradient,start:.zero,end:CGPoint(x:440,y:1920),options:[.drawsAfterEndLocation])
            ctx.setStrokeColor(palette.accent.withAlphaComponent(0.29).cgColor); ctx.setLineWidth(2.5)
            for radius:CGFloat in [374,407,440] {
                for center in [CGPoint(x:-120,y:-140),CGPoint(x:1200,y:2060)] {
                    ctx.strokeEllipse(in:CGRect(x:center.x-radius,y:center.y-radius,width:radius*2,height:radius*2))
                }
            }
            palette.accent.setFill(); palette.accent.setStroke()
            emblem(ctx,theme)
            sparkle(ctx,376,140,15); sparkle(ctx,704,140,15)
            sparkle(ctx,130,1740,28); sparkle(ctx,182,1704,13)
            sparkle(ctx,950,1740,28); sparkle(ctx,898,1704,13)
            let text = title.trimmingCharacters(in:.whitespacesAndNewlines)
            let font = UIFont(name:"Georgia-BoldItalic",size:108) ?? .italicSystemFont(ofSize:108)
            centered(text.isEmpty ? "Ngày của mình" : text, at:273, font:font, color:palette.ink, width:928)
            centered("LOCKET QMST",at:1723,font:.systemFont(ofSize:31,weight:.medium),color:palette.ink,width:340,kern:6.8)
            ctx.setStrokeColor(palette.ink.withAlphaComponent(0.51).cgColor); ctx.setLineWidth(3)
            for x:CGFloat in [222,730] {
                ctx.move(to:CGPoint(x:x,y:1723)); ctx.addLine(to:CGPoint(x:x+128,y:1723)); ctx.strokePath()
            }
            let paper = theme == .night ? UIColor(red:0.902,green:0.871,blue:0.992,alpha:1) : UIColor(red:1,green:0.98,blue:0.945,alpha:1)
            paper.setFill(); UIBezierPath(roundedRect:CGRect(x:44,y:364,width:992,height:1232),cornerRadius:50).fill()
            for (image,rect) in zip(images,frames(images.count)) {
                let scale = max(rect.width/image.size.width,rect.height/image.size.height)
                let w = image.size.width*scale, h = image.size.height*scale
                ctx.saveGState()
                UIBezierPath(roundedRect:rect,cornerRadius:34).addClip()
                image.draw(in:CGRect(x:rect.midX-w/2,y:rect.midY-h/2,width:w,height:h))
                ctx.restoreGState()
            }
        }
    }

    private static func centered(_ string:String, at y:CGFloat, font:UIFont, color:UIColor, width:CGFloat, kern:CGFloat = 0) {
        let text = string as NSString
        var attrs: [NSAttributedString.Key:Any] = [.font:font, .foregroundColor:color, .kern:kern]
        let scale = min(1,width/max(1,text.size(withAttributes:attrs).width))
        attrs[.font] = font.withSize(font.pointSize*scale)
        let size = text.size(withAttributes:attrs)
        text.draw(at:CGPoint(x:540-size.width/2,y:y-size.height/2),withAttributes:attrs)
    }

    private static func sparkle(_ ctx:CGContext, _ x:CGFloat, _ y:CGFloat, _ r:CGFloat) {
        let center = CGPoint(x:x,y:y)
        ctx.move(to:CGPoint(x:x,y:y-r))
        ctx.addQuadCurve(to:CGPoint(x:x+r*0.8,y:y),control:center); ctx.addQuadCurve(to:CGPoint(x:x,y:y+r),control:center)
        ctx.addQuadCurve(to:CGPoint(x:x-r*0.8,y:y),control:center); ctx.addQuadCurve(to:CGPoint(x:x,y:y-r),control:center)
        ctx.fillPath()
    }

    private static func emblem(_ ctx:CGContext, _ theme:StoryTheme) {
        ctx.saveGState(); ctx.translateBy(x:540,y:134)
        switch theme {
        case .sun:
            ctx.fillEllipse(in:CGRect(x:-31,y:-31,width:62,height:62))
            ctx.setLineWidth(7); ctx.setLineCap(.round)
            for _ in 0..<12 {
                ctx.move(to:CGPoint(x:0,y:43)); ctx.addLine(to:CGPoint(x:0,y:54)); ctx.strokePath()
                ctx.rotate(by:.pi/6)
            }
        case .night:
            ctx.move(to:CGPoint(x:6,y:-44))
            ctx.addCurve(to:CGPoint(x:15,y:41),control1:CGPoint(x:-63,y:-44),control2:CGPoint(x:-55,y:60))
            ctx.addQuadCurve(to:CGPoint(x:44,y:10),control:CGPoint(x:39,y:34))
            ctx.addCurve(to:CGPoint(x:6,y:-44),control1:CGPoint(x:5,y:36),control2:CGPoint(x:-23,y:-17))
            ctx.fillPath(); sparkle(ctx,26,-21,22)
        case .rose:
            ctx.move(to:CGPoint(x:0,y:42))
            ctx.addCurve(to:CGPoint(x:0,y:-25),control1:CGPoint(x:-90,y:-18),control2:CGPoint(x:-25,y:-65))
            ctx.addCurve(to:CGPoint(x:0,y:42),control1:CGPoint(x:25,y:-65),control2:CGPoint(x:90,y:-18))
            ctx.fillPath()
        }
        ctx.restoreGState()
    }
}
