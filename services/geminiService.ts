
import { GoogleGenAI, Type } from "@google/genai";

export class GeminiService {
  private static async getAI() {
    return new GoogleGenAI({ apiKey: process.env.API_KEY });
  }

  /**
   * Detects the main face in an image and returns normalized coordinates.
   */
  static async detectFace(base64Image: string): Promise<{x: number, y: number, width: number, height: number} | null> {
    const ai = await this.getAI();
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [
          {
            parts: [
              { inlineData: { data: base64Image.split(',')[1], mimeType: 'image/jpeg' } },
              { text: "Identify the bounding box of the most prominent face in this image. Return only the JSON object with keys 'x', 'y', 'width', 'height' as integers representing percentages (0-100) of the image dimensions." }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              width: { type: Type.NUMBER },
              height: { type: Type.NUMBER }
            },
            required: ['x', 'y', 'width', 'height']
          }
        }
      });

      const result = JSON.parse(response.text || '{}');
      return result;
    } catch (error) {
      console.error("Face detection failed:", error);
      return null;
    }
  }

  /**
   * Generates a transition video using Veo between two frames.
   */
  static async generateAITransition(
    startFrameBase64: string,
    endFrameBase64: string,
    prompt: string = "Create a smooth, cinematic visual transition from the first scene to the second scene"
  ): Promise<string> {
    const ai = await this.getAI();
    
    try {
      let operation = await ai.models.generateVideos({
        model: 'veo-3.1-fast-generate-preview',
        prompt: prompt,
        image: {
          imageBytes: startFrameBase64.split(',')[1],
          mimeType: 'image/jpeg',
        },
        config: {
          numberOfVideos: 1,
          resolution: '720p',
          aspectRatio: '16:9',
          lastFrame: {
            imageBytes: endFrameBase64.split(',')[1],
            mimeType: 'image/jpeg',
          }
        }
      });

      while (!operation.done) {
        await new Promise(resolve => setTimeout(resolve, 8000));
        operation = await ai.operations.getVideosOperation({ operation: operation });
      }

      const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
      if (!downloadLink) throw new Error("Falha ao gerar vídeo de transição.");

      const response = await fetch(`${downloadLink}&key=${process.env.API_KEY}`);
      const blob = await response.blob();
      return URL.createObjectURL(blob);
    } catch (error: any) {
      console.error("Erro na geração de vídeo:", error);
      if (error.message?.includes("Requested entity was not found")) {
        throw new Error("API_KEY_ERROR");
      }
      throw error;
    }
  }
}
