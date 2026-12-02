import type { SiteSettings } from '../types/church';

export const INITIAL_SETTINGS: SiteSettings = {
  church_name: 'O Evangelho da Paz',
  church_subtitle: 'A Comunidade Evangélica Pentecostal',
  presidents: 'Pr. Robson Andrade e Pra. Simone Andrade',
  motto: 'Ide por todo mundo e pregai o evangelho a toda criatura. (Marcos 16:15)',
  email: 'oevangelhodapaz@gmail.com',
  whatsapp: '+55 11 98364-6182',
  whatsapp_link: 'https://wa.me/5511983646182',
  address_line1: 'R. Profa. Nina Stocco, 529',
  address_line2: 'Jardim Catanduva · São Paulo – SP',
  address_full: 'R. Profa. Nina Stocco, 529 - Jardim Catanduva, São Paulo - SP',
  facebook_url: 'https://www.facebook.com/oevangelhodapaz',
  instagram_url: 'https://www.instagram.com/oevangelhodapaz',
  pastor_facebook_url: 'https://www.facebook.com/Pr.RobsonAndrade',
  gallery_external_url: 'https://www.facebook.com/oevangelhodapaz/photos',
  bible_online_url: 'https://www.bibliaonline.com.br/acf',
  maps_embed_url:
    'https://www.google.com/maps/embed?pb=!4v1795122116910!6m8!1m7!1ssOJ51AxXSOTjxm7gYwuXVQ!2m2!1d-23.62867155246288!2d-46.76040549956484!3f61.27!4f0!5f0.7820865974627469',
  maps_directions_url:
    'https://www.google.com/maps/search/?api=1&query=R.+Profa.+Nina+Stocco,+529+-+Jardim+Catanduva,+S%C3%A3o+Paulo+-+SP',
  pix_key: '',
  pix_key_type: 'CNPJ',
  pix_beneficiary: 'Comunidade Evangélica Pentecostal O Evangelho da Paz',
  pix_city: 'SAO PAULO',
  schedule: [
    { day: 'Terça-feira', time: '20:00h', title: 'Oração' },
    { day: 'Quarta-feira', time: '19:30h', title: 'Ensinamento Bíblico' },
    { day: 'Sexta-feira', time: '19:30h', title: 'Campanhas' },
    { day: 'Domingo', time: '09:00h', title: 'E.B.D. (Escola Bíblica Dominical)' },
    { day: 'Domingo', time: '10:00h', title: 'Culto da Família' },
  ],
};