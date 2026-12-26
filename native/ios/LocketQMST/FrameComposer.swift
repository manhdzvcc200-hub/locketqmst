import UIKit
import ImageIO

struct LoadedFrame {
    let item:CameraFrame
    let image:UIImage
}
extension UIColor {
    static func cameraInk(_ hex:String) -> UIColor {
        let rgb=Int(hex.dropFirst(),radix:16) ?? 0
        return UIColor(red:CGFloat(rgb >> 16)/255,green:CGFloat((rgb >> 8) & 255)/255,blue:CGFloat(rgb & 255)/255,alpha:1)
    }
}
enum FrameComposer {
    static func decode(_ data:Data,edge:Int) -> UIImage? {
        guard let source=CGImageSourceCreateWithData(data as CFData,nil),
              let props=CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
              let width=props[kCGImagePropertyPixelWidth] as? Int, let height=props[kCGImagePropertyPixelHeight] as? Int,
              (1...9000).contains(width),(1...9000).contains(height),width*height <= 8192*8192 else {return nil}
        let opts:[CFString:Any]=[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceCreateThumbnailWithTransform:true,
                                 kCGImageSourceThumbnailMaxPixelSize:edge,kCGImageSourceShouldCacheImmediately:true]
        guard let cg=CGImageSourceCreateThumbnailAtIndex(source,0,opts as CFDictionary) else {return nil}
        return UIImage(cgImage:cg)
    }
    static func renderer(_ size:CGSize) -> UIGraphicsImageRenderer {
        let format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=true
        return UIGraphicsImageRenderer(size:size,format:format)
    }
    private static func fit(_ image:UIImage,in size:CGSize) -> CGRect {
        let scale=min(size.width/max(1,image.size.width),size.height/max(1,image.size.height))
        let w=image.size.width*scale,h=image.size.height*scale
        return CGRect(x:(size.width-w)/2,y:(size.height-h)/2,width:w,height:h)
    }
    static func draw(_ design:CommunityFrame,side:CGFloat) -> UIImage {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = false
        let size = CGSize(width:side,height:side)
        let edge = side*0.032, footer = design.label.isEmpty ? edge:side*0.11
        let accent = max(1,side*0.003)
        let window = CGRect(x:edge,y:edge,width:side-2*edge,height:side-edge-footer)
        return UIGraphicsImageRenderer(size:size,format:format).image { context in
            let ctx = context.cgContext
            let border = UIColor.cameraInk(design.border), text = UIColor.cameraInk(design.textColor)
            UIColor.cameraInk(design.background).setFill(); context.fill(CGRect(origin:.zero,size:size))
            border.setFill(); context.fill(window.insetBy(dx:-accent,dy:-accent))
            ctx.clear(window)
            func motif(_ x:CGFloat,_ y:CGFloat) {
                let r = edge*0.29
                ctx.saveGState(); defer { ctx.restoreGState() }
                ctx.translateBy(x:x,y:y); ctx.scaleBy(x:r,y:r)
                switch design.decoration {
                case "checker","film":
                    let w:CGFloat = design.decoration == "film" ? 1.3:2
                    ctx.fill(CGRect(x:-w/2,y:-1,width:w,height:2))
                case "hearts":
                    ctx.move(to:CGPoint(x:0,y:1))
                    ctx.addCurve(to:CGPoint(x:0,y:-0.45),control1:CGPoint(x:-1.6,y:0),control2:CGPoint(x:-1,y:-1.5))
                    ctx.addCurve(to:CGPoint(x:0,y:1),control1:CGPoint(x:1,y:-1.5),control2:CGPoint(x:1.6,y:0))
                    ctx.fillPath()
                case "sparkle":
                    for _ in 0..<4 {
                        ctx.move(to:.zero); ctx.addLine(to:CGPoint(x:-0.28,y:-0.28))
                        ctx.addLine(to:CGPoint(x:0,y:-1)); ctx.addLine(to:CGPoint(x:0.28,y:-0.28))
                        ctx.closePath(); ctx.rotate(by:.pi/2)
                    }
                    ctx.fillPath()
                case "daisy":
                    for _ in 0..<6 {
                        ctx.fillEllipse(in:CGRect(x:0.15,y:-0.43,width:0.86,height:0.86)); ctx.rotate(by:.pi/3)
                    }
                    text.setFill(); ctx.fillEllipse(in:CGRect(x:-0.3,y:-0.3,width:0.6,height:0.6))
                default: break
                }
            }
            for idx in 0..<11 {
                let x = side*(0.05+CGFloat(idx)*0.09)
                motif(x,edge/2)
                if x < side-footer { motif(edge/2,x); motif(side-edge/2,x) }
                if design.label.isEmpty || x < side*0.15 || x > side*0.85 { motif(x,side-footer/2) }
            }
            if !design.label.isEmpty {
                let label = design.label as NSString
                let full = UIFont.systemFont(ofSize:side*0.026,weight:.medium)
                let maxWidth = side*0.84
                let scale = min(1,maxWidth/max(1,label.size(withAttributes:[.font:full]).width))
                let font = full.withSize(max(side*0.014,full.pointSize*scale))
                let style = NSMutableParagraphStyle(); style.alignment = .center; style.lineBreakMode = .byTruncatingTail
                let bounds = CGRect(x:(side-maxWidth)/2,y:side-(footer+font.lineHeight)/2,width:maxWidth,height:font.lineHeight+1)
                label.draw(in:bounds,withAttributes:[.font:font,.foregroundColor:text,.paragraphStyle:style])
            }
        }
    }
    static func overlay(_ image:UIImage,frame:LoadedFrame?) -> UIImage {
        guard let frame=frame else {return image}
        return renderer(image.size).image { _ in
            image.draw(at:.zero)
            frame.image.draw(in:fit(frame.image,in:image.size))
        }
    }
    static func booth(_ photos:[UIImage],frame:LoadedFrame,edge:CGFloat=1080) -> UIImage {
        let size=CGSize(width:edge,height:edge), area=fit(frame.image,in:size)
        return renderer(size).image { context in
            UIColor.cameraInk("#181816").setFill();context.fill(CGRect(origin:.zero,size:size))
            for (i,slot) in frame.item.slots.enumerated() {
                let rect=CGRect(x:area.minX+slot.minX*area.width,y:area.minY+slot.minY*area.height,width:slot.width*area.width,height:slot.height*area.height)
                let pad:CGFloat=frame.item.localArt.isEmpty ? edge*0.002:0
                let region=rect.insetBy(dx:-pad,dy:-pad).intersection(area)
                context.cgContext.saveGState();context.cgContext.clip(to:region)
                if i<photos.count {
                    let photo=photos[i]
                    let ratio=max(region.width/max(1,photo.size.width),region.height/max(1,photo.size.height))
                    let w=photo.size.width*ratio,h=photo.size.height*ratio
                    photo.draw(in:CGRect(x:rect.midX-w/2,y:rect.midY-h/2,width:w,height:h))
                } else {
                    UIColor.cameraInk(i==photos.count ? "#68532A":"#303038").setFill();context.fill(region)
                    let label=String(i+1) as NSString
                    let attrs:[NSAttributedString.Key:Any]=[.font:UIFont.boldSystemFont(ofSize:min(rect.height*0.4,edge*0.10)),.foregroundColor:UIColor.white]
                    let box=label.size(withAttributes:attrs)
                    label.draw(at:CGPoint(x:rect.midX-box.width/2,y:rect.midY-box.height/2),withAttributes:attrs)
                }
                context.cgContext.restoreGState()
            }
            frame.image.draw(in:area)
        }
    }
    static func flatten(_ image:UIImage,preset:CaptionPreset?,caption:String) -> UIImage {
        guard let preset=preset,!caption.clean.isEmpty else {return image}
        let text=caption.clean.replacingOccurrences(of:"\n",with:" ") as NSString
        let edge=image.size.width
        var attrs:[NSAttributedString.Key:Any]=[.font:UIFont.boldSystemFont(ofSize:edge*0.046),.foregroundColor:UIColor.cameraInk(preset.textColor)]
        let scale=min(1,edge*0.84/max(1,text.size(withAttributes:attrs).width))
        attrs[.font]=UIFont.boldSystemFont(ofSize:edge*0.046*scale)
        let box=text.size(withAttributes:attrs)
        let h=box.height+edge*0.025,w=box.width+edge*0.07
        let rect=CGRect(x:(edge-w)/2,y:edge*0.895-h/2,width:w,height:h)
        return renderer(image.size).image { context in
            image.draw(at:.zero)
            context.cgContext.saveGState()
            UIBezierPath(roundedRect:rect,cornerRadius:h/2).addClip()
            let colors=preset.colors.map { UIColor.cameraInk($0).cgColor }
            if let gradient=CGGradient(colorsSpace:CGColorSpaceCreateDeviceRGB(),colors:colors as CFArray,locations:nil) {
                context.cgContext.drawLinearGradient(gradient,start:CGPoint(x:rect.midX,y:rect.minY),end:CGPoint(x:rect.midX,y:rect.maxY),options:[])
            }
            context.cgContext.restoreGState()
            text.draw(at:CGPoint(x:rect.midX-box.width/2,y:rect.midY-box.height/2),withAttributes:attrs)
        }
    }
}
