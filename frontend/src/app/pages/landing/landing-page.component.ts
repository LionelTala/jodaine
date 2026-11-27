import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

interface PartnerCard {
  id: 'brasseries' | 'ucb' | 'guinness';
  title: string;
  imageSrc: string;
  imageAlt: string;
  products: string[];
}

@Component({
  selector: 'app-landing-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './landing-page.component.html',
  styleUrl: './landing-page.component.scss',
})
export class LandingPageComponent {
  // Remplacer par le chemin exact de votre logo officiel existant dans frontend/public/
  protected readonly logoSrc = '/logo.jpeg';
  protected readonly currentYear = new Date().getFullYear();

  protected readonly partners = signal<PartnerCard[]>([
    {
      id: 'brasseries',
      title: 'BRASSERIES DU CAMEROUN',
      imageSrc: '/brasserie.jpg',
      imageAlt: 'Diversité des bouteilles et boissons Brasseries du Cameroun distribuées par Jodaine Africa',
      products: [
        '33 Export',
        'Castel',
        'TOP',
        'Vimto',
        'Autres références de la brasserie',
      ],
    },
    {
      id: 'ucb',
      title: 'UCB',
      imageSrc: '/ucb.webp',
      imageAlt: 'Gamme de boissons UCB incluant Kadji Beer, K44 et Jus Spécial',
      products: [
        'Kadji Beer',
        'K44',
        'Jus Spécial',
      ],
    },
    {
      id: 'guinness',
      title: 'GUINNESS',
      imageSrc: '/gui.jpg',
      imageAlt: 'Gamme GUINNESS incluant Petite Guinness, Harp et Origine',
      products: [
        'Petite Guinness',
        'Harp',
        'Origine',
      ],
    },
  ]);
}