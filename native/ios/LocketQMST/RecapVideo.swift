import AVFoundation
import SwiftUI
import UIKit

// Reuse the same immutable pixel buffer for each frame of a still.
enum RecapVideo {
    private enum Failure: Error { case encoding }
    private static let width = 720, height = 1280, fps = 4
    static let secondsPerPhoto = 2

    static func make(images:[UIImage], title:String, theme:StoryTheme) async throws -> URL {
        guard (1...4).contains(images.count) else { throw Failure.encoding }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("QMST-Recap-\(UUID().uuidString).mp4")
        let writer = try AVAssetWriter(outputURL:file,fileType:.mp4)
        var complete = false
        defer {
            if !complete {
                if writer.status == .writing { writer.cancelWriting() }
                try? FileManager.default.removeItem(at:file)
            }
        }
        let settings:[String:Any] = [AVVideoCodecKey:AVVideoCodecType.h264,AVVideoWidthKey:width,AVVideoHeightKey:height,
                                     AVVideoCompressionPropertiesKey:[AVVideoAverageBitRateKey:2_500_000,AVVideoAllowFrameReorderingKey:false] as [String:Any]]
        let input = AVAssetWriterInput(mediaType:.video,outputSettings:settings)
        input.expectsMediaDataInRealTime = false
        let adapter = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:[
            kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String:width,kCVPixelBufferHeightKey as String:height,
            kCVPixelBufferCGBitmapContextCompatibilityKey as String:true])
        guard writer.canAdd(input) else { throw Failure.encoding }
        writer.add(input)
        guard writer.startWriting() else { throw Failure.encoding }
        writer.startSession(atSourceTime:.zero)
        guard let pool = adapter.pixelBufferPool else { throw Failure.encoding }
        var time = CMTime.zero
        let step = CMTime(value:1,timescale:CMTimeScale(fps))
        for image in images {
            try Task.checkCancellation()
            let buffer = try autoreleasepool {
                try pixelBuffer(StoryRenderer.render(images:[image],title:title,theme:theme),pool:pool)
            }
            for _ in 0..<(fps * secondsPerPhoto) {
                try Task.checkCancellation()
                var waits = 0
                while !input.isReadyForMoreMediaData {
                    guard writer.status == .writing, waits < 1000 else { throw Failure.encoding }
                    try await Task.sleep(nanoseconds:10_000_000)
                    waits += 1
                }
                guard adapter.append(buffer,withPresentationTime:time) else { throw Failure.encoding }
                time = CMTimeAdd(time,step)
            }
        }
        writer.endSession(atSourceTime:time)
        input.markAsFinished()
        await writer.finishWriting()
        try Task.checkCancellation()
        guard writer.status == .completed else { throw Failure.encoding }
        complete = true
        return file
    }

    private static func pixelBuffer(_ image:UIImage,pool:CVPixelBufferPool) throws -> CVPixelBuffer {
        var raw:CVPixelBuffer?
        guard let cg = image.cgImage, CVPixelBufferPoolCreatePixelBuffer(nil,pool,&raw) == kCVReturnSuccess,
              let buffer = raw, CVPixelBufferLockBaseAddress(buffer,[]) == kCVReturnSuccess else { throw Failure.encoding }
        defer { CVPixelBufferUnlockBaseAddress(buffer,[]) }
        guard let bytes = CVPixelBufferGetBaseAddress(buffer),
              let context = CGContext(data:bytes,width:width,height:height,bitsPerComponent:8,
                    bytesPerRow:CVPixelBufferGetBytesPerRow(buffer),space:CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo:CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue) else {
            throw Failure.encoding
        }
        context.interpolationQuality = .high
        context.draw(cg,in:CGRect(x:0,y:0,width:width,height:height))
        return buffer
    }
}

struct ShareRecap: UIViewControllerRepresentable {
    let file: URL
    func makeUIViewController(context:Context) -> UIActivityViewController {
        let controller = UIActivityViewController(activityItems:[file],applicationActivities:nil)
        controller.completionWithItemsHandler = { _,_,_,_ in try? FileManager.default.removeItem(at:file) }
        return controller
    }
    func updateUIViewController(_ controller:UIActivityViewController,context:Context) {}
}
