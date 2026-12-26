import SwiftUI
import CoreImage
import UIKit

// Edits are made from the same original. Switching filters never recompresses a JPEG.
@MainActor final class PhotoEditor: ObservableObject {
    enum Look: String,CaseIterable { case original = "Gốc", gold = "Nắng", mono = "Đen trắng", soft = "Dịu" }
    @Published var frames:[UIImage] = []
    @Published var booth = false
    @Published var boothFrame:LoadedFrame?
    @Published var selectedFrame:LoadedFrame?
    @Published private(set) var boothPreview:UIImage?
    var requiredPhotos:Int { boothFrame?.item.slots.count ?? 4 }
    var completedBooth:Bool { booth && frames.count == requiredPhotos }
    var usesFrame:Bool { boothFrame != nil || selectedFrame != nil }
    @Published var original:UIImage?
    @Published var preview:UIImage?
    @Published var look:Look = .original
    @Published var zoom:CGFloat = 1
    @Published var offset:CGSize = .zero
    @Published var processing = false
    private var version = 0
    private func clearImage() {
        version += 1; original = nil; preview = nil; processing = false; look = .original; center()
    }
    func reset() {
        frames = []; booth = false; boothFrame = nil; boothPreview = nil; selectedFrame = nil; clearImage()
    }
    func startBooth(_ frame:LoadedFrame?) {
        reset(); booth = true; boothFrame = frame; updateBoothPreview()
    }
    private func updateBoothPreview() {
        boothPreview = boothFrame.map { FrameComposer.booth(frames,frame:$0,edge:300) }
    }
    func undoPhoto() {
        guard booth, !frames.isEmpty else { return }
        frames.removeLast(); clearImage(); updateBoothPreview()
    }
    func center() { zoom = 1; offset = .zero }
    func accept(_ image:UIImage) -> UIImage? {
        if booth {
            guard frames.count < requiredPhotos else { return nil }
            frames.append(ExportPhoto.square(image,size:boothFrame == nil ? 540:840))
            guard completedBooth else { updateBoothPreview(); return nil }
            let result = boothFrame.map { FrameComposer.booth(frames,frame:$0) } ?? Self.collage(frames)
            boothPreview = nil; original = result; preview = result; return result
        }
        reset(); original = image; preview = image; return image
    }
    func transform(mirror:Bool) {
        guard let image = original, !processing else { return }
        let size = mirror ? image.size : CGSize(width:image.size.height,height:image.size.width)
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        original = UIGraphicsImageRenderer(size:size,format:format).image { renderer in
            let ctx = renderer.cgContext; ctx.translateBy(x:size.width/2,y:size.height/2)
            if mirror { ctx.scaleBy(x:-1,y:1) } else { ctx.rotate(by:.pi/2) }
            image.draw(in:CGRect(x:-image.size.width/2,y:-image.size.height/2,width:image.size.width,height:image.size.height))
        }
        if mirror { offset.width = -offset.width } else { center() }
        apply(look)
    }
    func apply(_ new:Look) {
        guard let source = original else { return }
        version += 1; let ticket = version; look = new
        if new == .original { preview = source; processing = false; return }
        processing = true
        Task {
            let result = await Task.detached(priority:.userInitiated) { Self.filter(source,look:new) }.value
            if ticket == version { self.preview = result; self.processing = false }
        }
    }
    private nonisolated static let context = CIContext(options:[.cacheIntermediates:false])
    private nonisolated static func filter(_ source:UIImage,look:Look) -> UIImage {
        guard let image = CIImage(image:source) else { return source }
        let rendered:CIImage
        switch look {
        case .original: return source
        case .gold: rendered = image.applyingFilter("CITemperatureAndTint",parameters:["inputNeutral":CIVector(x:6500,y:0),"inputTargetNeutral":CIVector(x:5200,y:0)])
        case .mono: rendered = image.applyingFilter("CIPhotoEffectMono")
        case .soft: rendered = image.applyingFilter("CIColorControls",parameters:[kCIInputSaturationKey:0.86,kCIInputBrightnessKey:0.045,kCIInputContrastKey:0.93])
        }
        guard let cg = context.createCGImage(rendered,from:image.extent) else { return source }
        return UIImage(cgImage:cg)
    }
    func clamp(_ value:CGSize,scale:CGFloat) -> CGSize {
        guard let image = preview else { return .zero }
        let ratio = scale/max(1,min(image.size.width,image.size.height))
        let dx = max(0,(image.size.width*ratio-1)/2), dy = max(0,(image.size.height*ratio-1)/2)
        return CGSize(width:min(dx,max(-dx,value.width)),height:min(dy,max(-dy,value.height)))
    }
    func export() -> UIImage? {
        guard let image = preview else { return nil }
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        let edge:CGFloat = 1080, ratio = edge * zoom / max(1,min(image.size.width,image.size.height))
        let w = image.size.width*ratio, h = image.size.height*ratio
        let shift = clamp(offset,scale:zoom)
        let cropped = UIGraphicsImageRenderer(size:CGSize(width:edge,height:edge),format:format).image { _ in
            image.draw(in:CGRect(x:(edge-w)/2+shift.width*edge,y:(edge-h)/2+shift.height*edge,width:w,height:h))
        }
        return FrameComposer.overlay(cropped,frame:selectedFrame)
    }
    static func collage(_ frames:[UIImage]) -> UIImage {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        return UIGraphicsImageRenderer(size:CGSize(width:1080,height:1080),format:format).image { ctx in
            UIColor(red:1,green:0.956,blue:0.83,alpha:1).setFill();ctx.fill(CGRect(x:0,y:0,width:1080,height:1080))
            for (index,frame) in frames.prefix(4).enumerated() {
                frame.draw(in:CGRect(x:CGFloat(26+523*(index%2)),y:CGFloat(26+523*(index/2)),width:505,height:505))
            }
        }
    }
}
struct CropPhoto: View {
    @EnvironmentObject var s: MobileStore
    @ObservedObject var editor:PhotoEditor
    let fallback:UIImage
    @GestureState private var pinch:CGFloat = 1
    @GestureState private var pan:CGSize = .zero
    var body:some View {
        GeometryReader { g in
            let side = max(1,g.size.width)
            let image = editor.preview ?? fallback
            let zoom = min(4,max(1,editor.zoom*pinch))
            let offset = editor.clamp(CGSize(width:editor.offset.width+pan.width/side,height:editor.offset.height+pan.height/side),scale:zoom)
            let ratio = side*zoom/max(1,min(image.size.width,image.size.height))
            ZStack(alignment:.topTrailing) {
                Image(uiImage:image).resizable().frame(width:image.size.width*ratio,height:image.size.height*ratio)
                    .position(x:side*(0.5+offset.width),y:side*(0.5+offset.height))
                    .frame(width:side,height:side).clipped().contentShape(Rectangle())
                    .accessibilityLabel("Ảnh của bạn. Kéo hoặc chụm hai ngón tay để căn ảnh.")
                    .gesture(MagnificationGesture().updating($pinch) { value,state,_ in state = value }.onEnded { value in
                        editor.zoom = min(4,max(1,editor.zoom*value)); editor.offset = editor.clamp(editor.offset,scale:editor.zoom)
                    })
                    .simultaneousGesture(DragGesture().updating($pan) { value,state,_ in state = value.translation }.onEnded { value in
                        let shift = CGSize(width:editor.offset.width+value.translation.width/side,height:editor.offset.height+value.translation.height/side)
                        editor.offset = editor.clamp(shift,scale:editor.zoom)
                    })
                if let frame = editor.selectedFrame {
                    Image(uiImage:frame.image).resizable().scaledToFit().frame(width:side,height:side)
                        .allowsHitTesting(false).accessibilityLabel(Text(frame.item.name))
                }
                if let item = s.draftPreset, !s.draftCaption.clean.isEmpty {
                    CaptionChip(item:item,title:s.draftCaption).padding(.horizontal,12).padding(.bottom,side*0.06)
                        .frame(width:side,height:side,alignment:.bottom).allowsHitTesting(false)
                }
                RoundAction(symbol:"viewfinder",label:"Căn giữa ảnh") { editor.center() }.padding(12)
                if editor.processing { ProgressView().tint(.gold).frame(width:side,height:side) }
            }.frame(width:side,height:side)
        }
    }
}
struct PhotoLooks: View {
    @ObservedObject var editor:PhotoEditor
    var body:some View {
        ScrollView(.horizontal,showsIndicators:false) {
            HStack(spacing:8) {
                RoundAction(symbol:"arrow.left.and.right",label:"Lật ảnh") { editor.transform(mirror:true) }.disabled(editor.processing)
                ForEach(PhotoEditor.Look.allCases,id:\.rawValue) { option in
                    let active = option == editor.look
                    Button(option.rawValue) { editor.apply(option) }.font(.subheadline.bold()).foregroundColor(active ? .onGold:.pageText)
                        .padding(.horizontal,15).frame(minHeight:44).background(active ? Color.sunFill:.panel,in:Capsule())
                        .accessibilityAddTraits(active ? .isSelected:[])
                }
            }
        }
    }
}
